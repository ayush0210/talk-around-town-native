#import "GeofenceLocationManager.h"
#import "LocationStore.h"
#import "GLMKeychain.h"
#import <UIKit/UIKit.h>
#import <UserNotifications/UserNotifications.h>

// UserDefaults keys — shared with NativeGeofenceModule.m. Only non-sensitive
// data lives here now: base URL, diagnostics, pending/retry/recent-event
// bookkeeping. The auth token (Keychain, see kAuthKeychainService below) and
// saved-location coordinates (LocationStore.h, Keychain-backed) do not.
static NSString *const kBaseURL         = @"geofence_base_url";
static NSString *const kDiagEvents      = @"geofence_diag_events";
static NSString *const kPendingNotif    = @"geofence_pending_notification";
static NSString *const kRetryEvents     = @"geofence_retry_events";
static NSString *const kRecentEvents    = @"geofence_recent_events";
static NSString *const kActiveAccount   = @"geofence_active_account";
static const NSInteger kMaxDiagEvents   = 50;
static const NSInteger kMaxRetryEvents  = 20;
static const CLLocationDistance kRadius = 100.0; // metres — matches Android & backend
static const NSTimeInterval kDuplicateWindowSeconds = 10 * 60;
static const NSInteger kMaxOSRegions    = 20; // CLLocationManager's per-app monitored-region cap

// Keychain service/account for the JWT access token (one device-wide token, not
// per saved-account-id — the active account owns whichever token is currently stored).
static NSString *const kAuthKeychainService = @"com.enact.auth";
static NSString *const kAuthKeychainAccount = @"access_token";

// Class-level serial queue serializes all retry-queue reads and writes.
// Using a class-level (not instance-level) queue guards correctly even if the
// singleton contract is ever violated by a second instance.
static dispatch_queue_t GLM_retryQueue(void) {
    static dispatch_queue_t q;
    static dispatch_once_t t;
    dispatch_once(&t, ^{
        q = dispatch_queue_create("com.enact.geofence.retry", DISPATCH_QUEUE_SERIAL);
    });
    return q;
}

@implementation GeofenceLocationManager {
    NSString *_activeAccountId;
}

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
        _activeAccountId = [[NSUserDefaults standardUserDefaults] stringForKey:kActiveAccount];
    }
    return self;
}

#pragma mark - Public API

- (void)setActiveAccount:(NSString *)accountId {
    _activeAccountId = accountId;
    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    if (accountId.length) {
        [ud setObject:accountId forKey:kActiveAccount];
    } else {
        [ud removeObjectForKey:kActiveAccount];
    }
    [ud synchronize];
    [self logEvent:@"ACCOUNT_SET" meta:nil];
}

- (NSString *)activeAccountId {
    return _activeAccountId;
}

- (void)saveAuthToken:(NSString *)token {
    [GLMKeychain setString:token service:kAuthKeychainService account:kAuthKeychainAccount];
    [self logEvent:@"TOKEN_SAVED" meta:nil];
    [self retryPendingGeofenceEvents];
}

- (void)clearAuthToken {
    [GLMKeychain deleteService:kAuthKeychainService account:kAuthKeychainAccount];
    [[NSUserDefaults standardUserDefaults] removeObjectForKey:kPendingNotif];
    [[NSUserDefaults standardUserDefaults] removeObjectForKey:kRetryEvents];
    [[NSUserDefaults standardUserDefaults] removeObjectForKey:kActiveAccount];
    [[NSUserDefaults standardUserDefaults] synchronize];
    [self unregisterAllRegions];
    _activeAccountId = nil;
    [self logEvent:@"TOKEN_CLEARED" meta:nil];
}

/**
 * Account deletion: permanently removes this account's saved-location data and
 * unregisters/clears everything else logout already clears, so no queued
 * background work (a region still monitored, a retry still queued) can fire for
 * this account afterward.
 */
- (void)clearAccountData:(NSString *)accountId {
    [self unregisterAllRegions];
    [LocationStore clearAccount:accountId];
    [self clearAuthToken];
    [self logEvent:@"ACCOUNT_DATA_CLEARED" meta:nil];
}

- (void)applicationDidBecomeActive {
    [self reconcilePermissionsAndRegistrations];
    [self retryPendingGeofenceEvents];
}

- (void)registerRegionsFromStoreWithCompletion:(GeofenceCompletion)completion {
    if (!_activeAccountId.length) {
        if (completion) completion(nil);
        return;
    }
    NSArray<NSDictionary *> *locations = [LocationStore allForAccount:_activeAccountId];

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

    // CLLocationManager enforces a per-app cap (kMaxOSRegions); registering more
    // fails the whole batch. Prioritize the most recently added locations so a
    // long-time user doesn't silently lose geofencing for every saved location.
    NSArray<NSDictionary *> *sorted = [locations sortedArrayUsingComparator:^NSComparisonResult(NSDictionary *a, NSDictionary *b) {
        return [b[@"createdAt"] compare:a[@"createdAt"] ?: @0];
    }];
    NSArray<NSDictionary *> *toRegister = sorted.count > kMaxOSRegions
        ? [sorted subarrayWithRange:NSMakeRange(0, kMaxOSRegions)] : sorted;
    if (toRegister.count < sorted.count) {
        [self logEvent:@"REGIONS_OS_LIMIT_TRUNCATED" meta:@{@"total": @(sorted.count), @"registered": @(toRegister.count)}];
    }

    NSInteger count = 0;
    for (NSDictionary *loc in toRegister) {
        NSString *identifier = [NSString stringWithFormat:@"%@", loc[@"id"]];
        CLLocationCoordinate2D center = CLLocationCoordinate2DMake(
            [loc[@"lat"] doubleValue], [loc[@"lng"] doubleValue]);
        CLLocationDistance radius = loc[@"radiusMeters"] ? [loc[@"radiusMeters"] doubleValue] : kRadius;
        CLCircularRegion *region = [[CLCircularRegion alloc]
            initWithCenter:center radius:radius identifier:identifier];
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
        // User just granted "Always" — restore from the local store.
        [self registerRegionsFromStoreWithCompletion:nil];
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
    NSString *token   = [GLMKeychain stringForService:kAuthKeychainService account:kAuthKeychainAccount];
    NSString *baseURL = [[NSUserDefaults standardUserDefaults] stringForKey:kBaseURL];
    if (!token.length || !baseURL.length) {
        [self logEvent:@"REGION_ENTER_NO_CREDENTIALS" meta:@{@"locationId": locationId}];
        return;
    }

    // Request extended background execution window. Without this, the app has ~5 seconds
    // after didEnterRegion before iOS suspends it again.
    __block UIBackgroundTaskIdentifier bgTask = UIBackgroundTaskInvalid;
    __block BOOL bgTaskEnded = NO;
    void (^endBgTask)(void) = ^{
        if (!bgTaskEnded && bgTask != UIBackgroundTaskInvalid) {
            bgTaskEnded = YES;
            [[UIApplication sharedApplication] endBackgroundTask:bgTask];
            bgTask = UIBackgroundTaskInvalid;
        }
    };
    bgTask = [[UIApplication sharedApplication] beginBackgroundTaskWithName:@"GeofenceEnter"
        expirationHandler:^{
            [self logEvent:@"BG_TASK_EXPIRED" meta:@{@"locationId": locationId}];
            endBgTask();
        }];

    // Minute-bucket idempotency key prevents double-processing the same region entry
    long long bucket = (long long)([[NSDate date] timeIntervalSince1970] / 60.0);
    NSString *idempotencyKey = [NSString stringWithFormat:@"%@-%lld", locationId, bucket];

    if ([self shouldSuppressDuplicateForKey:idempotencyKey locationId:locationId]) {
        [self logEvent:@"REGION_ENTER_SUPPRESSED_DUPLICATE" meta:@{
            @"locationId": locationId,
            @"idempotencyKey": idempotencyKey
        }];
        endBgTask();
        return;
    }

    [self sendGeofenceEnterForLocationId:locationId
                          idempotencyKey:idempotencyKey
                              completion:^{
        endBgTask();
    }];
}

- (void)sendGeofenceEnterForLocationId:(NSString *)locationId
                        idempotencyKey:(NSString *)idempotencyKey
                            completion:(void (^)(void))completion {
    NSString *token   = [GLMKeychain stringForService:kAuthKeychainService account:kAuthKeychainAccount];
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

    [self logEvent:@"BACKEND_REQUEST_START" meta:@{
        @"locationId": locationId,
        @"idempotencyKey": idempotencyKey
    }];

    [[[NSURLSession sharedSession] dataTaskWithRequest:req
        completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
            NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
            NSInteger code = http ? http.statusCode : 0;
            [self logEvent:@"BACKEND_RESPONSE" meta:@{@"locationId": locationId, @"code": @(code)}];

            if (!error && code == 200 && data) {
                NSDictionary *json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
                NSString *status = json[@"status"];

                if ([status isEqualToString:@"success"]) {
                    // The backend only ever returns `locationName` for a pre-migration
                    // legacy row (see utils/locationNotificationPayload.js on the
                    // backend). For every location created after the privacy
                    // migration it's absent, so the real display name is substituted
                    // in here from this device's own LocationStore record — the
                    // backend never learns it.
                    NSString *backendName = json[@"locationName"];
                    NSString *localName = nil;
                    if (!backendName.length && self->_activeAccountId.length) {
                        NSDictionary *record = [LocationStore recordForId:locationId account:self->_activeAccountId];
                        localName = record[@"name"];
                    }
                    NSString *locationName = backendName.length ? backendName : localName;

                    NSString *title = locationName.length
                        ? [NSString stringWithFormat:@"You've arrived at %@", locationName]
                        : (json[@"title"] ?: @"You've arrived at your saved location");
                    NSString *notifBody = json[@"body"] ?: @"Tap for parenting tips";

                    // Store for JS to consume on next foreground via getPendingNotification()
                    [self storePendingNotification:json];
                    [self showLocalNotificationTitle:title
                                                body:notifBody
                                          locationId:locationId
                                      idempotencyKey:idempotencyKey];
                    [self logEvent:@"NOTIFICATION_SHOWN" meta:@{
                        @"locationId": locationId,
                        @"idempotencyKey": idempotencyKey,
                        @"source": @"ios_native_geofence"
                    }];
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
    // Capture immutable copies so the block doesn't retain the caller's mutable state
    NSString *safeLocationId  = [locationId copy];
    NSString *safeKey         = [idempotencyKey copy];
    NSString *safeReason      = [reason copy] ?: @"unknown";

    dispatch_async(GLM_retryQueue(), ^{
        NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
        // arrayForKey: returns nil (not a non-array) when the stored object is the wrong type,
        // so this handles nil and malformed data safely.
        NSArray *stored = [ud arrayForKey:kRetryEvents];

        // Deep-copy each entry as mutable. NSUserDefaults returns immutable NSDictionary
        // objects (__NSDictionaryI); a shallow mutableCopy of the outer array leaves the
        // inner dicts immutable, causing the "unrecognized selector setObject:forKeyedSubscript:"
        // crash when we try to update an existing entry.
        NSMutableArray *events = [NSMutableArray arrayWithCapacity:stored.count];
        for (id item in stored) {
            if ([item isKindOfClass:[NSDictionary class]]) {
                [events addObject:[(NSDictionary *)item mutableCopy]];
            }
        }

        NSMutableDictionary *existing = nil;
        for (NSMutableDictionary *event in events) {
            if ([[event objectForKey:@"idempotencyKey"] isEqualToString:safeKey]) {
                existing = event;
                break;
            }
        }

        if (existing) {
            NSInteger attempts = [[existing objectForKey:@"attempts"] integerValue] + 1;
            [existing setObject:@(attempts)                                      forKey:@"attempts"];
            [existing setObject:safeReason                                       forKey:@"lastError"];
            [existing setObject:@([[NSDate date] timeIntervalSince1970] * 1000) forKey:@"lastAttemptAt"];
        } else {
            [events addObject:[NSMutableDictionary dictionaryWithDictionary:@{
                @"locationId":     safeLocationId,
                @"idempotencyKey": safeKey,
                @"attempts":       @0,
                @"createdAt":      @([[NSDate date] timeIntervalSince1970] * 1000),
                @"lastError":      safeReason
            }]];
        }

        if ((NSInteger)events.count > kMaxRetryEvents) {
            [events removeObjectsInRange:NSMakeRange(0, events.count - kMaxRetryEvents)];
        }
        [ud setObject:events forKey:kRetryEvents];
        [ud synchronize];
        // logEvent touches kDiagEvents (a separate key), so calling it here is safe
        [self logEvent:@"RETRY_EVENT_QUEUED" meta:@{@"locationId": safeLocationId, @"reason": safeReason}];
    });
}

- (void)removeRetryForIdempotencyKey:(NSString *)idempotencyKey {
    if (!idempotencyKey.length) return;
    NSString *safeKey = [idempotencyKey copy];
    dispatch_async(GLM_retryQueue(), ^{
        NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
        NSArray *stored = [ud arrayForKey:kRetryEvents];
        NSMutableArray *remaining = [NSMutableArray array];
        for (id event in stored) {
            if (![event isKindOfClass:[NSDictionary class]]) continue;
            if (![[event objectForKey:@"idempotencyKey"] isEqualToString:safeKey]) {
                [remaining addObject:event];
            }
        }
        [ud setObject:remaining forKey:kRetryEvents];
        [ud synchronize];
    });
}

- (void)retryPendingGeofenceEvents {
    // Snapshot the queue while holding the serial lock, then do network work outside it
    // so the lock is not held during potentially long-running I/O.
    __block NSArray *snapshot = nil;
    dispatch_sync(GLM_retryQueue(), ^{
        NSArray *stored = [[NSUserDefaults standardUserDefaults] arrayForKey:kRetryEvents];
        NSMutableArray *valid = [NSMutableArray array];
        for (id item in stored) {
            if ([item isKindOfClass:[NSDictionary class]]) {
                [valid addObject:item];
            }
        }
        snapshot = [valid copy];
    });

    if (!snapshot.count) return;
    [self logEvent:@"RETRY_EVENTS_START" meta:@{@"count": @(snapshot.count)}];
    for (NSDictionary *event in snapshot) {
        NSString *locationId     = [NSString stringWithFormat:@"%@", event[@"locationId"]     ?: @""];
        NSString *idempotencyKey = [NSString stringWithFormat:@"%@", event[@"idempotencyKey"] ?: @""];
        if (!locationId.length || !idempotencyKey.length) continue;
        [self sendGeofenceEnterForLocationId:locationId idempotencyKey:idempotencyKey completion:nil];
    }
}

- (void)_flushRetryQueueForTesting {
    dispatch_sync(GLM_retryQueue(), ^{});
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

- (BOOL)shouldSuppressDuplicateForKey:(NSString *)idempotencyKey locationId:(NSString *)locationId {
    if (!idempotencyKey.length && !locationId.length) return NO;

    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    NSMutableDictionary *recent = [([ud dictionaryForKey:kRecentEvents] ?: @{}) mutableCopy];
    NSTimeInterval now = [[NSDate date] timeIntervalSince1970];
    NSString *key = idempotencyKey.length ? idempotencyKey : locationId;
    NSNumber *previous = recent[key];

    NSMutableDictionary *trimmed = [NSMutableDictionary dictionary];
    for (NSString *eventKey in recent) {
        NSNumber *ts = recent[eventKey];
        if ([ts isKindOfClass:[NSNumber class]] && now - ts.doubleValue < kDuplicateWindowSeconds * 3) {
            trimmed[eventKey] = ts;
        }
    }

    if ([previous isKindOfClass:[NSNumber class]] && now - previous.doubleValue < kDuplicateWindowSeconds) {
        [ud setObject:trimmed forKey:kRecentEvents];
        [ud synchronize];
        return YES;
    }

    trimmed[key] = @(now);
    [ud setObject:trimmed forKey:kRecentEvents];
    [ud synchronize];
    return NO;
}

- (void)showLocalNotificationTitle:(NSString *)title
                              body:(NSString *)body
                        locationId:(NSString *)locationId
                    idempotencyKey:(NSString *)idempotencyKey {
    UNMutableNotificationContent *content = [UNMutableNotificationContent new];
    content.title   = title;
    content.body    = body;
    content.sound   = [UNNotificationSound defaultSound];
    content.userInfo = @{
        @"locationId": locationId ?: @"",
        @"idempotencyKey": idempotencyKey ?: @"",
        @"source": @"ios_native_geofence"
    };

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
    } else if (_activeAccountId.length && _locationManager.monitoredRegions.count == 0) {
        [self registerRegionsFromStoreWithCompletion:nil];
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
