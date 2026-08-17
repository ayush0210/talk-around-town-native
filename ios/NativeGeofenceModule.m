#import "NativeGeofenceModule.h"
#import "GeofenceLocationManager.h"
#import <React/RCTLog.h>
#import <CoreLocation/CoreLocation.h>

static NSString *const kBaseURL      = @"geofence_base_url";
static NSString *const kPendingNotif = @"geofence_pending_notification";
static NSString *const kDiagEvents   = @"geofence_diag_events";

@implementation NativeGeofenceModule

RCT_EXPORT_MODULE(NativeGeofenceModule)

// Bridge module methods can be called from any thread
+ (BOOL)requiresMainQueueSetup { return NO; }

/** Store BASE_URL in UserDefaults for the native background handlers. */
RCT_EXPORT_METHOD(initialize:(NSString *)baseURL) {
    [[NSUserDefaults standardUserDefaults] setObject:baseURL forKey:kBaseURL];
    [[NSUserDefaults standardUserDefaults] synchronize];
    [[GeofenceLocationManager shared] logEvent:@"MODULE_INITIALIZE" meta:@{@"baseURL": baseURL}];
}

RCT_EXPORT_METHOD(saveAuthToken:(NSString *)token) {
    [[GeofenceLocationManager shared] saveAuthToken:token];
}

RCT_EXPORT_METHOD(clearAuthToken) {
    [[GeofenceLocationManager shared] clearAuthToken];
}

/**
 * Registers iOS region monitoring for the given locations.
 * Requires CLAuthorizationStatus.authorizedAlways — rejects the promise if not granted.
 * locations is an array of {id, lat, lng, name, type}.
 */
RCT_EXPORT_METHOD(registerGeofences:(NSArray *)locations
                            resolver:(RCTPromiseResolveBlock)resolve
                            rejecter:(RCTPromiseRejectBlock)reject) {
    NSString *baseURL = [[NSUserDefaults standardUserDefaults] stringForKey:kBaseURL];
    if (!baseURL.length) {
        reject(@"NO_BASE_URL", @"Call initialize() before registerGeofences()", nil);
        return;
    }
    [[GeofenceLocationManager shared]
        registerRegionsWithLocations:locations
        baseURL:baseURL
        completion:^(NSError *err) {
            if (err) {
                reject(@"GEOFENCE_ERROR", err.localizedDescription, err);
            } else {
                resolve(nil);
            }
        }];
}

RCT_EXPORT_METHOD(unregisterAllGeofences:(RCTPromiseResolveBlock)resolve
                                rejecter:(RCTPromiseRejectBlock)reject) {
    [[GeofenceLocationManager shared] unregisterAllRegions];
    resolve(nil);
}

RCT_EXPORT_METHOD(getRegisteredGeofenceIds:(RCTPromiseResolveBlock)resolve
                                  rejecter:(RCTPromiseRejectBlock)reject) {
    resolve([[GeofenceLocationManager shared] registeredRegionIds]);
}

/**
 * Returns any notification data stored by GeofenceLocationManager while JS was not running.
 * Keys: title, body, locationType, locationName, tips (JSON string), _ts.
 */
RCT_EXPORT_METHOD(getPendingNotification:(RCTPromiseResolveBlock)resolve
                                rejecter:(RCTPromiseRejectBlock)reject) {
    NSDictionary *pending = [[NSUserDefaults standardUserDefaults] dictionaryForKey:kPendingNotif];
    if (!pending) {
        resolve(nil);
        return;
    }
    NSMutableDictionary *result = [NSMutableDictionary dictionaryWithDictionary:pending];
    // tips is already a JSON string (normalized in storePendingNotification)
    resolve(result);
}

RCT_EXPORT_METHOD(clearPendingNotification) {
    [[NSUserDefaults standardUserDefaults] removeObjectForKey:kPendingNotif];
    [[NSUserDefaults standardUserDefaults] synchronize];
}

/** Returns native diagnostic events as a JSON string for DiagnosticsScreen. */
RCT_EXPORT_METHOD(getNativeDiagEvents:(RCTPromiseResolveBlock)resolve
                              rejecter:(RCTPromiseRejectBlock)reject) {
    NSArray *events = [[NSUserDefaults standardUserDefaults] arrayForKey:kDiagEvents] ?: @[];
    NSData *data = [NSJSONSerialization dataWithJSONObject:events options:0 error:nil];
    NSString *json = data ? [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] : @"[]";
    resolve(json);
}

@end
