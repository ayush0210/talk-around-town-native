#import "GeofenceLocationManager.h"
#import <UIKit/UIKit.h>
#import <UserNotifications/UserNotifications.h>

// UserDefaults keys — shared with NativeGeofenceModule.m
static NSString *const kAuthToken       = @"geofence_auth_token";
static NSString *const kBaseURL         = @"geofence_base_url";
static NSString *const kCachedRegions   = @"geofence_regions";
static NSString *const kDiagEvents      = @"geofence_diag_events";
static NSString *const kPendingNotif    = @"geofence_pending_notification";
static NSString *const kRetryEvents     = @"geofence_retry_events";
static const NSInteger kMaxDiagEvents   = 50;
static const NSInteger kMaxRetryEvents  = 20;
static const CLLocationDistance kRadius = 100.0; // metres — matches Android & backend

@implementation GeofenceLocationManager

+ (instancetype)shared {
    static GeofenceLocationManager *instance;
    static dispatch_once_t token;
    dispatch_once(&token, ^{ instance = [GeofenceLocationManager new]; });
    return instance;
}

- (instancetype)init {
    self = [super init];
    if (self) {
        _locationManager = [CLLocationManager new];
        _locationManager.delegate = self;
        _locationManager.desiredAccuracy = kCLLocationAccuracyHundredMeters;
        // Required for background region monitoring to work when app is suspended
        _locationManager.allowsBackgroundLocationUpdates = YES;
        _locationManager.pausesLocationUpdatesAutomatically = NO;
        // Request "Always" on startup so the system can prompt the user.
        // If already granted, this is a no-op.
        [_locationManager requestAlwaysAuthorization];
    }
    return self;
}

#pragma mark - Public API

- (void)saveAuthToken:(NSString *)token {
    [[NSUserDefaults standardUserDefaults] setObject:token forKey:kAuthToken];
    [[NSUserDefaults standardUserDefaults] synchronize];
    [self logEvent:@"TOKEN_SAVED" meta:nil];
    [self retryPendingGeofenceEvents];
}

- (void)clearAuthToken {
    [[NSUserDefaults standardUserDefaults] removeObjectForKey:kAuthToken];
    [[NSUserDefaults standardUserDefaults] removeObjectForKey:kCachedRegions];
    [[NSUserDefaults standardUserDefaults] removeObjectForKey:kPendingNotif];
    [[NSUserDefaults standardUserDefaults] removeObjectForKey:kRetryEvents];
    [[NSUserDefaults standardUserDefaults] synchronize];
    [self unregisterAllRegions];
    [self logEvent:@"TOKEN_CLEARED" meta:nil];
}

- (void)applicationDidBecomeActive {
    [self reconcilePermissionsAndRegistrations];
    [self retryPendingGeofenceEvents];
}

- (void)registerRegionsWithLocations:(NSArray<NSDictionary *> *)locations
                             baseURL:(NSString *)baseURL
                          completion:(GeofenceCompletion)completion {
    // Persist baseURL for use in background network calls
    [[NSUserDefaults standardUserDefaults] setObject:baseURL forKey:kBaseURL];

    // Persist locations so they can be restored after the permission is granted
    [[NSUserDefaults standardUserDefaults] setObject:locations forKey:kCachedRegions];
    [[NSUserDefaults standardUserDefaults] synchronize];

    // iOS region monitoring requires kCLAuthorizationStatusAuthorizedAlways.
    // If not yet granted, request it — the delegate will re-register once granted.
    CLAuthorizationStatus status = [self currentAuthStatus];
    if (status == kCLAuthorizationStatusNotDetermined) {
        [self logEvent:@"REGISTER_REQUESTING_ALWAYS_PERMISSION" meta:nil];
        [_locationManager requestAlwaysAuthorization];
        if (completion) completion(nil); // delegate will finish the job
        return;
    }
    if (status != kCLAuthorizationStatusAuthorizedAlways) {
        // Already determined but not "Always" — request upgrade.
        // On iOS 14+ this re-prompts only if currently "When In Use".
        [self logEvent:@"REGISTER_NEEDS_ALWAYS_PERMISSION" meta:@{@"status": @(status)}];
        [_locationManager requestAlwaysAuthorization];
        if (completion) completion(nil); // delegate handles if granted
        return;
    }

    // Clear existing regions before re-registering (always operate on the full set)
    [self unregisterAllRegions];

    NSInteger count = 0;
    for (NSDictionary *loc in locations) {
        NSString *identifier = [NSString stringWithFormat:@"%@", loc[@"id"]];
        CLLocationCoordinate2D center = CLLocationCoordinate2DMake(
            [loc[@"lat"] doubleValue], [loc[@"lng"] doubleValue]);
        CLCircularRegion *region = [[CLCircularRegion alloc]
            initWithCenter:center radius:kRadius identifier:identifier];
        region.notifyOnEntry = YES;
        region.notifyOnExit  = NO;
        [_locationManager startMonitoringForRegion:region];
        count++;
    }

    [self logEvent:@"REGIONS_REGISTERED" meta:@{@"count": @(count)}];
    if (completion) completion(nil);
}

- (void)unregisterAllRegions {
    NSInteger removed = _locationManager.monitoredRegions.count;
    for (CLRegion *region in _locationManager.monitoredRegions) {
        [_locationManager stopMonitoringForRegion:region];
    }
    if (removed > 0) {
        [self logEvent:@"REGIONS_UNREGISTERED" meta:@{@"count": @(removed)}];
    }
}

- (NSArray<NSString *> *)registeredRegionIds {
    NSMutableArray *ids = [NSMutableArray array];
    for (CLRegion *r in _locationManager.monitoredRegions) [ids addObject:r.identifier];
    return ids;
}

#pragma mark - CLLocationManagerDelegate

- (void)locationManagerDidChangeAuthorization:(CLLocationManager *)manager {
    CLAuthorizationStatus status = [self currentAuthStatus];
    [self logEvent:@"AUTH_STATUS_CHANGED" meta:@{@"status": @(status)}];

    if (status == kCLAuthorizationStatusAuthorizedAlways) {
        // User just granted "Always" — restore any pending region registrations
        NSArray *cached = [[NSUserDefaults standardUserDefaults] arrayForKey:kCachedRegions];
        NSString *baseURL = [[NSUserDefaults standardUserDefaults] stringForKey:kBaseURL];
        if (cached.count > 0 && baseURL.length > 0) {
            [self registerRegionsWithLocations:cached baseURL:baseURL completion:nil];
        }
    }
}

- (void)locationManager:(CLLocationManager *)manager didEnterRegion:(CLRegion *)region {
    [self logEvent:@"REGION_ENTERED" meta:@{@"regionId": region.identifier}];
    [self handleRegionEnter:region.identifier];
}

- (void)locationManager:(CLLocationManager *)manager monitoringDidFailForRegion:(nullable CLRegion *)region withError:(NSError *)error {
    [self logEvent:@"MONITOR_FAILED" meta:@{
        @"regionId": region.identifier ?: @"unknown",
        @"error": error.localizedDescription
    }];
}

- (void)locationManager:(CLLocationManager *)manager didStartMonitoringForRegion:(CLRegion *)region {
    [self logEvent:@"MONITORING_STARTED" meta:@{@"regionId": region.identifier}];
}

#pragma mark - Geofence Entry Handler

/**
 * Called from didEnterRegion. Makes a synchronous-style async call to the backend
 * within a UIBackgroundTask execution window (~30–60 s granted by iOS).
 * Shows a local notification with the returned tip content — no FCM dependency.
 */
- (void)handleRegionEnter:(NSString *)locationId {
    NSString *token   = [[NSUserDefaults standardUserDefaults] stringForKey:kAuthToken];
    NSString *baseURL = [[NSUserDefaults standardUserDefaults] stringForKey:kBaseURL];
    if (!token.length || !baseURL.length) {
        [self logEvent:@"REGION_ENTER_NO_CREDENTIALS" meta:@{@"locationId": locationId}];
        return;
    }

    // Request extended background execution window. Without this, the app has ~5 seconds
    // after didEnterRegion before iOS suspends it again.
    __block UIBackgroundTaskIdentifier bgTask = UIBackgroundTaskInvalid;
    bgTask = [[UIApplication sharedApplication] beginBackgroundTaskWithName:@"GeofenceEnter"
        expirationHandler:^{
            [self logEvent:@"BG_TASK_EXPIRED" meta:@{@"locationId": locationId}];
            [[UIApplication sharedApplication] endBackgroundTask:bgTask];
            bgTask = UIBackgroundTaskInvalid;
        }];

    // Minute-bucket idempotency key prevents double-processing the same region entry
    long long bucket = (long long)([[NSDate date] timeIntervalSince1970] / 60.0);
    NSString *idempotencyKey = [NSString stringWithFormat:@"%@-%lld", locationId, bucket];

    [self sendGeofenceEnterForLocationId:locationId
                          idempotencyKey:idempotencyKey
                              completion:^{
        [[UIApplication sharedApplication] endBackgroundTask:bgTask];
        bgTask = UIBackgroundTaskInvalid;
    }];
}

- (void)sendGeofenceEnterForLocationId:(NSString *)locationId
                        idempotencyKey:(NSString *)idempotencyKey
                            completion:(void (^)(void))completion {
    NSString *token   = [[NSUserDefaults standardUserDefaults] stringForKey:kAuthToken];
    NSString *baseURL = [[NSUserDefaults standardUserDefaults] stringForKey:kBaseURL];
    if (!token.length || !baseURL.length) {
        [self enqueueRetryForLocationId:locationId idempotencyKey:idempotencyKey reason:@"missing_credentials"];
        if (completion) completion();
        return;
    }

    NSURL *url = [NSURL URLWithString:[NSString stringWithFormat:@"%@/endpoint/geofence-enter", baseURL]];
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:url
        cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:20.0];
    req.HTTPMethod = @"POST";
    [req setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
    [req setValue:[NSString stringWithFormat:@"Bearer %@", token] forHTTPHeaderField:@"Authorization"];

    NSDictionary *body = @{
        @"locationId": @(locationId.integerValue),
        @"idempotencyKey": idempotencyKey,
        @"platform": @"ios",
    };
    req.HTTPBody = [NSJSONSerialization dataWithJSONObject:body options:0 error:nil];

    [self logEvent:@"BACKEND_REQUEST_START" meta:@{@"locationId": locationId}];

    [[[NSURLSession sharedSession] dataTaskWithRequest:req
        completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
            NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
            NSInteger code = http ? http.statusCode : 0;
            [self logEvent:@"BACKEND_RESPONSE" meta:@{@"locationId": locationId, @"code": @(code)}];

            if (!error && code == 200 && data) {
                NSDictionary *json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
                NSString *status = json[@"status"];

                if ([status isEqualToString:@"success"]) {
                    NSString *title = json[@"title"] ?: @"You've arrived at a saved location";
                    NSString *notifBody = json[@"body"] ?: @"Tap for parenting tips";

                    // Store for JS to consume on next foreground via getPendingNotification()
                    [self storePendingNotification:json];
                    [self showLocalNotificationTitle:title body:notifBody locationId:locationId];
                    [self logEvent:@"NOTIFICATION_SHOWN" meta:@{@"locationId": locationId}];
                    [self removeRetryForIdempotencyKey:idempotencyKey];
                } else if ([status isEqualToString:@"cooldown"] || [status isEqualToString:@"duplicate"]) {
                    [self removeRetryForIdempotencyKey:idempotencyKey];
                } else {
                    [self logEvent:@"NO_NOTIFICATION" meta:@{@"status": status ?: @"?"}];
                    [self enqueueRetryForLocationId:locationId idempotencyKey:idempotencyKey reason:status ?: @"unknown_status"];
                }
            } else {
                [self logEvent:@"BACKEND_FAILED" meta:@{
                    @"locationId": locationId,
                    @"code": @(code),
                    @"error": error.localizedDescription ?: @"none"
                }];
                [self enqueueRetryForLocationId:locationId idempotencyKey:idempotencyKey reason:error.localizedDescription ?: @"http_error"];
            }

            if (completion) completion();
        }] resume];
}

- (void)enqueueRetryForLocationId:(NSString *)locationId idempotencyKey:(NSString *)idempotencyKey reason:(NSString *)reason {
    if (!locationId.length || !idempotencyKey.length) return;
    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    NSMutableArray *events = [([ud arrayForKey:kRetryEvents] ?: @[]) mutableCopy];
    NSMutableDictionary *existing = nil;
    for (NSMutableDictionary *event in events) {
        if ([event[@"idempotencyKey"] isEqualToString:idempotencyKey]) {
            existing = event;
            break;
        }
    }
    if (existing) {
        NSInteger attempts = [existing[@"attempts"] integerValue] + 1;
        existing[@"attempts"] = @(attempts);
        existing[@"lastError"] = reason ?: @"unknown";
        existing[@"lastAttemptAt"] = @([[NSDate date] timeIntervalSince1970] * 1000);
    } else {
        [events addObject:[@{
            @"locationId": locationId,
            @"idempotencyKey": idempotencyKey,
            @"attempts": @0,
            @"createdAt": @([[NSDate date] timeIntervalSince1970] * 1000),
            @"lastError": reason ?: @"unknown"
        } mutableCopy]];
    }
    if ((NSInteger)events.count > kMaxRetryEvents) {
        [events removeObjectsInRange:NSMakeRange(0, events.count - kMaxRetryEvents)];
    }
    [ud setObject:events forKey:kRetryEvents];
    [ud synchronize];
    [self logEvent:@"RETRY_EVENT_QUEUED" meta:@{@"locationId": locationId, @"reason": reason ?: @"unknown"}];
}

- (void)removeRetryForIdempotencyKey:(NSString *)idempotencyKey {
    if (!idempotencyKey.length) return;
    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    NSArray *events = [ud arrayForKey:kRetryEvents] ?: @[];
    NSMutableArray *remaining = [NSMutableArray array];
    for (NSDictionary *event in events) {
        if (![event[@"idempotencyKey"] isEqualToString:idempotencyKey]) {
            [remaining addObject:event];
        }
    }
    [ud setObject:remaining forKey:kRetryEvents];
    [ud synchronize];
}

- (void)retryPendingGeofenceEvents {
    NSArray *events = [[NSUserDefaults standardUserDefaults] arrayForKey:kRetryEvents] ?: @[];
    if (!events.count) return;
    [self logEvent:@"RETRY_EVENTS_START" meta:@{@"count": @(events.count)}];
    for (NSDictionary *event in events) {
        NSString *locationId = [NSString stringWithFormat:@"%@", event[@"locationId"] ?: @""];
        NSString *idempotencyKey = [NSString stringWithFormat:@"%@", event[@"idempotencyKey"] ?: @""];
        if (!locationId.length || !idempotencyKey.length) continue;
        [self sendGeofenceEnterForLocationId:locationId idempotencyKey:idempotencyKey completion:nil];
    }
}

- (void)storePendingNotification:(NSDictionary *)json {
    NSMutableDictionary *payload = [NSMutableDictionary dictionaryWithDictionary:json];
    // Normalize tips to JSON string so NativeGeofenceModule can return it uniformly
    id tips = payload[@"tips"];
    if ([tips isKindOfClass:[NSArray class]]) {
        NSData *d = [NSJSONSerialization dataWithJSONObject:tips options:0 error:nil];
        payload[@"tips"] = d ? [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding] : @"[]";
    }
    payload[@"_ts"] = @([[NSDate date] timeIntervalSince1970] * 1000);
    [[NSUserDefaults standardUserDefaults] setObject:payload forKey:kPendingNotif];
    [[NSUserDefaults standardUserDefaults] synchronize];
}

- (void)showLocalNotificationTitle:(NSString *)title body:(NSString *)body locationId:(NSString *)locationId {
    UNMutableNotificationContent *content = [UNMutableNotificationContent new];
    content.title   = title;
    content.body    = body;
    content.sound   = [UNNotificationSound defaultSound];
    content.userInfo = @{@"locationId": locationId, @"source": @"geofence"};

    // nil trigger = deliver immediately; this works from background execution window
    UNNotificationRequest *request = [UNNotificationRequest
        requestWithIdentifier:[NSString stringWithFormat:@"geo-%@-%lld", locationId,
            (long long)([[NSDate date] timeIntervalSince1970])]
        content:content trigger:nil];

    [[UNUserNotificationCenter currentNotificationCenter]
        addNotificationRequest:request withCompletionHandler:^(NSError *err) {
            if (err) [self logEvent:@"NOTIFICATION_FAILED" meta:@{@"error": err.localizedDescription}];
        }];
}

#pragma mark - Helpers

- (void)reconcilePermissionsAndRegistrations {
    BOOL servicesEnabled = [CLLocationManager locationServicesEnabled];
    CLAuthorizationStatus status = [self currentAuthStatus];
    [self logEvent:@"PERMISSION_RECONCILE" meta:@{
        @"locationServicesEnabled": @(servicesEnabled),
        @"authorizationStatus": @(status)
    }];

    if (!servicesEnabled || status != kCLAuthorizationStatusAuthorizedAlways) {
        if (_locationManager.monitoredRegions.count > 0) {
            [self unregisterAllRegions];
        }
    } else {
        NSArray *cached = [[NSUserDefaults standardUserDefaults] arrayForKey:kCachedRegions];
        NSString *baseURL = [[NSUserDefaults standardUserDefaults] stringForKey:kBaseURL];
        if (cached.count > 0 && baseURL.length > 0 && _locationManager.monitoredRegions.count == 0) {
            [self registerRegionsWithLocations:cached baseURL:baseURL completion:nil];
        }
    }

    [[UNUserNotificationCenter currentNotificationCenter] getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
        [self logEvent:@"NOTIFICATION_PERMISSION_RECONCILE" meta:@{
            @"authorizationStatus": @(settings.authorizationStatus),
            @"alertSetting": @(settings.alertSetting),
            @"soundSetting": @(settings.soundSetting)
        }];
    }];
}

- (CLAuthorizationStatus)currentAuthStatus {
    if (@available(iOS 14.0, *)) { return _locationManager.authorizationStatus; }
    return [CLLocationManager authorizationStatus];
}

#pragma mark - Diagnostics

- (void)logEvent:(NSString *)eventName meta:(nullable NSDictionary *)meta {
    NSLog(@"[GeofenceLM] %@ %@", eventName, meta ?: @{});

    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    NSMutableArray *events = [([ud arrayForKey:kDiagEvents] ?: @[]) mutableCopy];

    NSMutableDictionary *entry = [NSMutableDictionary dictionary];
    entry[@"ts"] = [[NSDate date] description];
    entry[@"event"] = eventName;
    entry[@"platform"] = @"ios";
    if (meta) entry[@"meta"] = meta;
    [events addObject:entry];

    if ((NSInteger)events.count > kMaxDiagEvents) {
        [events removeObjectsInRange:NSMakeRange(0, events.count - kMaxDiagEvents)];
    }
    [ud setObject:events forKey:kDiagEvents];
    [ud synchronize];
}

@end
