#import <CoreLocation/CoreLocation.h>
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

typedef void (^GeofenceCompletion)(NSError * _Nullable error);

/**
 * Singleton CLLocationManager wrapper for region (geofence) monitoring.
 *
 * Owned by AppDelegate so it lives for the full app lifecycle. CLLocationManager
 * must be allocated on the main thread and its delegate retained for the duration.
 *
 * When the OS delivers a region-enter event (even if the app is killed), iOS relaunches
 * the app in the background and calls locationManager:didEnterRegion:. This class handles
 * that delegate call: it makes a network request to /endpoint/geofence-enter and shows
 * a local UNUserNotificationCenter notification with the returned tip content.
 *
 * No React Native code runs in this path — this is a fully native implementation.
 */
@interface GeofenceLocationManager : NSObject <CLLocationManagerDelegate>

@property (nonatomic, strong, readonly) CLLocationManager *locationManager;

+ (instancetype)shared;

/**
 * Register circular regions for the given locations array.
 * Each element must have keys: id (number), lat (number), lng (number), name (string), type (string).
 * Persists the list to UserDefaults for restoration after app restart or permission re-grant.
 */
- (void)registerRegionsWithLocations:(NSArray<NSDictionary *> *)locations
                             baseURL:(NSString *)baseURL
                          completion:(GeofenceCompletion)completion;

- (void)unregisterAllRegions;
- (NSArray<NSString *> *)registeredRegionIds;
- (void)saveAuthToken:(NSString *)token;
- (void)clearAuthToken;
- (void)applicationDidBecomeActive;

/** Exposes log method to NativeGeofenceModule for MODULE_INITIALIZE events. */
- (void)logEvent:(NSString *)eventName meta:(nullable NSDictionary *)meta;

@end

NS_ASSUME_NONNULL_END
