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
 * Marks which account's LocationStore records subsequent registration/restore
 * calls operate on. Must be called with the new account's id on login/account
 * switch, before registerRegionsFromStoreWithCompletion: — see
 * AuthContext.tsx's login()/logout() ordering and LocationStore.h.
 */
- (void)setActiveAccount:(nullable NSString *)accountId;

/** The account id set by setActiveAccount:, or nil if none/logged out. */
- (nullable NSString *)activeAccountId;

/**
 * Registers circular regions for the active account's current LocationStore
 * records — never from a list passed in by JS. This is what "register geofences
 * from local records" means in practice; see LocationStore.h.
 */
- (void)registerRegionsFromStoreWithCompletion:(GeofenceCompletion)completion;

- (void)unregisterAllRegions;
- (NSArray<NSString *> *)registeredRegionIds;
- (void)saveAuthToken:(NSString *)token;
- (void)clearAuthToken;
/** Account deletion: wipes this account's LocationStore data and unregisters regions/token. */
- (void)clearAccountData:(NSString *)accountId;
- (void)applicationDidBecomeActive;

/** Exposes log method to NativeGeofenceModule for MODULE_INITIALIZE events. */
- (void)logEvent:(NSString *)eventName meta:(nullable NSDictionary *)meta;

@end

NS_ASSUME_NONNULL_END
