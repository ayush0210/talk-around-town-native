#import <XCTest/XCTest.h>
#import "GeofenceLocationManager.h"

// Match the key used inside GeofenceLocationManager.m
static NSString *const kTestRetryEventsKey = @"geofence_retry_events";

// Expose private retry-queue methods so the test can call them directly
@interface GeofenceLocationManager (RetryQueueTesting)
- (void)enqueueRetryForLocationId:(NSString *)locationId
                   idempotencyKey:(NSString *)idempotencyKey
                           reason:(NSString *)reason;
- (void)removeRetryForIdempotencyKey:(NSString *)idempotencyKey;
- (void)retryPendingGeofenceEvents;
// Drains GLM_retryQueue via dispatch_sync so tests can read NSUserDefaults immediately after.
// A timed run-loop spin is not a reliable barrier; this is.
- (void)_flushRetryQueueForTesting;
@end

@interface GeofenceLocationManagerTests : XCTestCase
@end

@implementation GeofenceLocationManagerTests

- (void)setUp {
    [super setUp];
    [[NSUserDefaults standardUserDefaults] removeObjectForKey:kTestRetryEventsKey];
    [[NSUserDefaults standardUserDefaults] synchronize];
}

- (void)tearDown {
    [[NSUserDefaults standardUserDefaults] removeObjectForKey:kTestRetryEventsKey];
    [[NSUserDefaults standardUserDefaults] synchronize];
    [super tearDown];
}

// Drain GLM_retryQueue by submitting a synchronous no-op after the async work.
// This is a proper barrier: it returns only after all previously-enqueued blocks finish.
- (void)waitForRetryQueue {
    [[GeofenceLocationManager shared] _flushRetryQueueForTesting];
}

- (NSArray *)storedEvents {
    return [[NSUserDefaults standardUserDefaults] arrayForKey:kTestRetryEventsKey] ?: @[];
}

// -------------------------------------------------------------------------
// 1. Empty queue
// -------------------------------------------------------------------------
- (void)testEnqueueToEmptyQueue {
    [[GeofenceLocationManager shared] enqueueRetryForLocationId:@"42"
                                                 idempotencyKey:@"42-100"
                                                         reason:@"network_error"];
    [self waitForRetryQueue];

    NSArray *events = [self storedEvents];
    XCTAssertEqual(events.count, 1u);

    NSDictionary *entry = events.firstObject;
    XCTAssertEqualObjects(entry[@"locationId"],     @"42");
    XCTAssertEqualObjects(entry[@"idempotencyKey"], @"42-100");
    XCTAssertEqualObjects(entry[@"attempts"],       @0);
    XCTAssertEqualObjects(entry[@"lastError"],      @"network_error");
    XCTAssertNotNil(entry[@"createdAt"]);
}

// -------------------------------------------------------------------------
// 2. Queue restored from NSUserDefaults (simulates previous app session)
// -------------------------------------------------------------------------
- (void)testEnqueueWithQueueRestoredFromUserDefaults {
    NSArray *existing = @[@{
        @"locationId":     @"1",
        @"idempotencyKey": @"1-200",
        @"attempts":       @2,
        @"createdAt":      @(1000000.0),
        @"lastError":      @"timeout"
    }];
    [[NSUserDefaults standardUserDefaults] setObject:existing forKey:kTestRetryEventsKey];
    [[NSUserDefaults standardUserDefaults] synchronize];

    [[GeofenceLocationManager shared] enqueueRetryForLocationId:@"99"
                                                 idempotencyKey:@"99-300"
                                                         reason:@"http_error"];
    [self waitForRetryQueue];

    NSArray *events = [self storedEvents];
    XCTAssertEqual(events.count, 2u, @"Original + new entry");

    NSDictionary *original = events[0];
    XCTAssertEqualObjects(original[@"idempotencyKey"], @"1-200");
    XCTAssertEqualObjects(original[@"attempts"], @2, @"Existing entry must be unchanged");

    NSDictionary *newEntry = events[1];
    XCTAssertEqualObjects(newEntry[@"locationId"],     @"99");
    XCTAssertEqualObjects(newEntry[@"idempotencyKey"], @"99-300");
}

// -------------------------------------------------------------------------
// 3. Updating an existing entry (same idempotencyKey)
//    This is the exact crash scenario: the loaded dict was __NSDictionaryI.
// -------------------------------------------------------------------------
- (void)testUpdateExistingRetryEntry {
    NSArray *existing = @[@{
        @"locationId":     @"7",
        @"idempotencyKey": @"7-500",
        @"attempts":       @1,
        @"createdAt":      @(2000000.0),
        @"lastError":      @"timeout"
    }];
    [[NSUserDefaults standardUserDefaults] setObject:existing forKey:kTestRetryEventsKey];
    [[NSUserDefaults standardUserDefaults] synchronize];

    // Must update in place, not create a duplicate
    XCTAssertNoThrow([[GeofenceLocationManager shared]
                      enqueueRetryForLocationId:@"7"
                                idempotencyKey:@"7-500"
                                        reason:@"connection_reset"],
                     @"Must not crash when updating an entry restored from NSUserDefaults");
    [self waitForRetryQueue];

    NSArray *events = [self storedEvents];
    XCTAssertEqual(events.count, 1u, @"No duplicate must be created");

    NSDictionary *entry = events.firstObject;
    XCTAssertEqualObjects(entry[@"attempts"],  @2, @"attempts must increment from 1 to 2");
    XCTAssertEqualObjects(entry[@"lastError"], @"connection_reset");
    XCTAssertNotNil(entry[@"lastAttemptAt"],   @"lastAttemptAt must be written on update");
}

// -------------------------------------------------------------------------
// 4. Concurrent enqueue attempts
// -------------------------------------------------------------------------
- (void)testConcurrentEnqueueAttempts {
    NSUInteger count = 10;
    dispatch_group_t group = dispatch_group_create();
    GeofenceLocationManager *mgr = [GeofenceLocationManager shared];

    for (NSUInteger i = 0; i < count; i++) {
        NSString *locId = [NSString stringWithFormat:@"%lu", (unsigned long)i];
        NSString *key   = [NSString stringWithFormat:@"loc%lu-999", (unsigned long)i];
        dispatch_group_async(group, dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
            [mgr enqueueRetryForLocationId:locId idempotencyKey:key reason:@"concurrent_test"];
        });
    }

    // Wait for all callers to have dispatched to the serial queue
    dispatch_group_wait(group, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(5 * NSEC_PER_SEC)));
    // Wait for the serial queue itself to drain
    [self waitForRetryQueue];

    NSArray *events = [self storedEvents];
    XCTAssertEqual(events.count, count,
                   @"All %lu concurrent enqueues must produce distinct entries with no data loss",
                   (unsigned long)count);
}

// -------------------------------------------------------------------------
// 5. Nil / malformed stored data
// -------------------------------------------------------------------------
- (void)testNilOrMalformedStoredData {
    // Store a non-array value; arrayForKey: returns nil for wrong types
    [[NSUserDefaults standardUserDefaults] setObject:@"garbage_string" forKey:kTestRetryEventsKey];
    [[NSUserDefaults standardUserDefaults] synchronize];

    XCTAssertNoThrow([[GeofenceLocationManager shared]
                      enqueueRetryForLocationId:@"5"
                                idempotencyKey:@"5-111"
                                        reason:@"malformed_data_test"],
                     @"Must not throw when stored data is the wrong type");
    [self waitForRetryQueue];

    NSArray *events = [self storedEvents];
    XCTAssertEqual(events.count, 1u, @"Must recover gracefully and write a fresh entry");
    XCTAssertEqualObjects([events.firstObject objectForKey:@"locationId"], @"5");
}

@end
