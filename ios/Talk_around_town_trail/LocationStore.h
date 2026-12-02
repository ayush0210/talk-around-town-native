#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/**
 * Keychain-backed, account-scoped repository for saved-location records — the
 * iOS counterpart to Android's LocationStore.kt. Single local source of truth
 * shared by the RN JS layer (via NativeGeofenceModule) and
 * GeofenceLocationManager's background region-enter handling, so geofence
 * registration never depends on the JS runtime or a network round-trip.
 *
 * One Keychain item per account (service "com.enact.locations", account
 * `<accountId>`) holding a JSON array of records — see GLMKeychain.h for the
 * accessibility/backup policy. A record dictionary has keys: id (string), lat
 * (number), lng (number), name (string), category (string), description
 * (string or NSNull), radiusMeters (number), pendingSync (bool), createdAt
 * (number, ms epoch). The backend only ever learns `id` and `category`.
 */
@interface LocationStore : NSObject

+ (NSArray<NSDictionary *> *)allForAccount:(NSString *)accountId;
+ (nullable NSDictionary *)recordForId:(NSString *)locationId account:(NSString *)accountId;
+ (void)upsertRecord:(NSDictionary *)record account:(NSString *)accountId;
+ (void)reassignId:(NSString *)oldId toId:(NSString *)newId account:(NSString *)accountId;
+ (void)updateFields:(NSDictionary *)patch forId:(NSString *)locationId account:(NSString *)accountId;
+ (void)deleteId:(NSString *)locationId account:(NSString *)accountId;

/** Wipes this account's saved-location data outright — logout/account-switch/deletion. */
+ (void)clearAccount:(NSString *)accountId;

@end

NS_ASSUME_NONNULL_END
