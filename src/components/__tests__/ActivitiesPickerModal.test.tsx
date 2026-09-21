/**
 * @format
 */
import 'react-native';
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {TouchableOpacity, Text} from 'react-native';
import {describe, it, expect, jest, afterEach} from '@jest/globals';
import ActivitiesPickerModal from '../ActivitiesPickerModal';

const flushMicrotasks = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});

const mockFetchResolving = (activities: string[]) => {
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({activities}),
  })) as unknown as typeof fetch;
};

const expandGroup = async (
  tree: renderer.ReactTestRenderer,
  labelPrefix: string,
) => {
  const headerText = tree.root
    .findAllByType(Text)
    .find(
      n =>
        typeof n.props.children === 'string' &&
        n.props.children.startsWith(labelPrefix),
    );
  let node: renderer.ReactTestInstance | null = headerText ?? null;
  while (node && node.type !== TouchableOpacity) {
    node = node.parent;
  }
  await act(async () => {
    (node as renderer.ReactTestInstance).props.onPress();
  });
};

describe('ActivitiesPickerModal', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('loads approved activities and groups them into collapsible sections', async () => {
    mockFetchResolving(['Bath time', 'Reading together']);

    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderer.create(
        <ActivitiesPickerModal
          visible
          initialSelected={[]}
          token={null}
          onClose={() => {}}
          onSave={() => {}}
        />,
      );
    });
    await flushMicrotasks();

    const texts = tree!.root.findAllByType(Text).map(n => n.props.children);
    expect(texts.flat().join(' ')).toContain('Personal care');
    expect(texts.flat().join(' ')).toContain('Books & literacy');
  });

  it('selecting an activity and pressing Done reports the new selection', async () => {
    mockFetchResolving(['Bath time', 'Reading together']);

    const onSave = jest.fn();
    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderer.create(
        <ActivitiesPickerModal
          visible
          initialSelected={[]}
          token={null}
          onClose={() => {}}
          onSave={onSave}
        />,
      );
    });
    await flushMicrotasks();

    await expandGroup(tree!, 'Personal care');
    const chip = tree!.root
      .findAllByType(TouchableOpacity)
      .find(n => n.props.accessibilityLabel === 'Bath time');
    await act(async () => {
      chip!.props.onPress();
    });

    const doneButton = tree!.root
      .findAllByType(Text)
      .find(n => n.props.children === 'Done');
    let doneNode: renderer.ReactTestInstance | null = doneButton ?? null;
    while (doneNode && doneNode.type !== TouchableOpacity) {
      doneNode = doneNode.parent;
    }
    await act(async () => {
      (doneNode as renderer.ReactTestInstance).props.onPress();
    });

    expect(onSave).toHaveBeenCalledWith(['Bath time']);
  });

  it('closing without pressing Done never calls onSave (draft is discarded)', async () => {
    mockFetchResolving(['Bath time']);

    const onSave = jest.fn();
    const onClose = jest.fn();
    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderer.create(
        <ActivitiesPickerModal
          visible
          initialSelected={[]}
          token={null}
          onClose={onClose}
          onSave={onSave}
        />,
      );
    });
    await flushMicrotasks();

    await expandGroup(tree!, 'Personal care');
    const chip = tree!.root
      .findAllByType(TouchableOpacity)
      .find(n => n.props.accessibilityLabel === 'Bath time');
    await act(async () => {
      chip!.props.onPress();
    });

    const closeIconButton = tree!.root.findAllByType(TouchableOpacity)[0];
    await act(async () => {
      closeIconButton.props.onPress();
    });

    expect(onClose).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('a failed activities fetch shows a retry affordance without crashing', async () => {
    global.fetch = jest.fn(async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderer.create(
        <ActivitiesPickerModal
          visible
          initialSelected={[]}
          token={null}
          onClose={() => {}}
          onSave={() => {}}
        />,
      );
    });
    await flushMicrotasks();

    const texts = tree!.root.findAllByType(Text).map(n => n.props.children);
    expect(texts.flat().join(' ')).toContain("Couldn't load activities");
    errorSpy.mockRestore();
  });
});
