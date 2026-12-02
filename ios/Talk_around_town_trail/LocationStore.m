#import "LocationStore.h"
#import "GLMKeychain.h"
#import "GeofenceLocationManager.h"

static NSString *const kLocationsService = @"com.enact.locations";

@implementation LocationStore

+ (NSArray<NSDictionary *> *)allForAccount:(NSString *)accountId {
    NSString *raw = [GLMKeychain stringForService:kLocationsService account:accountId];
    if (!raw.length) return @[];

    NSData *data = [raw dataUsingEncoding:NSUTF8StringEncoding];
    NSError *error = nil;
    id parsed = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:&error] : nil;

    // Never throw/crash on a corrupted or unreadable store — callers (including
    // background region registration) must be able to proceed with "no saved
    // locations" rather than fail. Logged as an event name only, never the raw
    // (undecryptable or malformed) payload.
    if (![parsed isKindOfClass:[NSArray class]]) {
        [[GeofenceLocationManager shared] logEvent:@"LOCATION_STORE_READ_CORRUPTED"
                                               meta:@{@"error": error.localizedDescription ?: @"malformed"}];
        return @[];
    }

    NSMutableArray<NSDictionary *> *records = [NSMutableArray array];
    for (id item in (NSArray *)parsed) {
        if ([item isKindOfClass:[NSDictionary class]] &&
            [(NSDictionary *)item objectForKey:@"id"] &&
            [(NSDictionary *)item objectForKey:@"lat"] &&
            [(NSDictionary *)item objectForKey:@"lng"]) {
            [records addObject:item];
        }
        // Silently skip any single malformed entry rather than discarding the
        // whole list — one corrupted record must not take every location with it.
    }
    return records;
}

+ (nullable NSDictionary *)recordForId:(NSString *)locationId account:(NSString *)accountId {
    for (NSDictionary *record in [self allForAccount:accountId]) {
        if ([[NSString stringWithFormat:@"%@", record[@"id"]] isEqualToString:locationId]) {
            return record;
        }
    }
    return nil;
}

+ (void)upsertRecord:(NSDictionary *)record account:(NSString *)accountId {
    NSString *recordId = [NSString stringWithFormat:@"%@", record[@"id"]];
    NSMutableArray<NSDictionary *> *all = [[self allForAccount:accountId] mutableCopy];
    [all filterUsingPredicate:[NSPredicate predicateWithBlock:^BOOL(NSDictionary *existing, NSDictionary *bindings) {
        return ![[NSString stringWithFormat:@"%@", existing[@"id"]] isEqualToString:recordId];
    }]];
    [all addObject:record];
    [self saveAll:all account:accountId];
}

+ (void)reassignId:(NSString *)oldId toId:(NSString *)newId account:(NSString *)accountId {
    NSMutableArray<NSDictionary *> *all = [NSMutableArray array];
    for (NSDictionary *record in [self allForAccount:accountId]) {
        if ([[NSString stringWithFormat:@"%@", record[@"id"]] isEqualToString:oldId]) {
            NSMutableDictionary *updated = [record mutableCopy];
            updated[@"id"] = newId;
            updated[@"pendingSync"] = @NO;
            [all addObject:updated];
        } else {
            [all addObject:record];
        }
    }
    [self saveAll:all account:accountId];
}

+ (void)updateFields:(NSDictionary *)patch forId:(NSString *)locationId account:(NSString *)accountId {
    NSMutableArray<NSDictionary *> *all = [NSMutableArray array];
    for (NSDictionary *record in [self allForAccount:accountId]) {
        if ([[NSString stringWithFormat:@"%@", record[@"id"]] isEqualToString:locationId]) {
            NSMutableDictionary *updated = [record mutableCopy];
            for (NSString *key in patch) {
                updated[key] = patch[key];
            }
            [all addObject:updated];
        } else {
            [all addObject:record];
        }
    }
    [self saveAll:all account:accountId];
}

+ (void)deleteId:(NSString *)locationId account:(NSString *)accountId {
    NSMutableArray<NSDictionary *> *all = [[self allForAccount:accountId] mutableCopy];
    [all filterUsingPredicate:[NSPredicate predicateWithBlock:^BOOL(NSDictionary *existing, NSDictionary *bindings) {
        return ![[NSString stringWithFormat:@"%@", existing[@"id"]] isEqualToString:locationId];
    }]];
    [self saveAll:all account:accountId];
}

+ (void)saveAll:(NSArray<NSDictionary *> *)records account:(NSString *)accountId {
    NSData *data = [NSJSONSerialization dataWithJSONObject:records options:0 error:nil];
    NSString *json = data ? [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] : @"[]";
    [GLMKeychain setString:json service:kLocationsService account:accountId];
}

+ (void)clearAccount:(NSString *)accountId {
    [GLMKeychain deleteService:kLocationsService account:accountId];
}

@end
