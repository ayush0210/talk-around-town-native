import 'react-native';
import React from 'react';
import {Text} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {describe, it, expect, jest} from '@jest/globals';
import PersonalizationFeedCard from '../PersonalizationFeedCard';

const findByAccessibilityLabel = (tree: renderer.ReactTestRenderer, label: string) =>
  tree.root.findAll(n => n.props?.accessibilityLabel === label)[0];

describe('PersonalizationFeedCard', () => {
  it('calls onDismiss when the close icon is pressed', () => {
    const onDismiss = jest.fn();
    const tree = renderer.create(
      <PersonalizationFeedCard
        childName="Leo"
        quickOptions={['Dinosaurs', 'Animals']}
        onPersonalize={jest.fn()}
        onNotNow={jest.fn()}
        onDismiss={onDismiss}
      />,
    );
    act(() => {
      findByAccessibilityLabel(tree, 'Dismiss personalization card').props.onPress();
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('calls onNotNow for the "Not now" action', () => {
    const onNotNow = jest.fn();
    const tree = renderer.create(
      <PersonalizationFeedCard
        childName="Leo"
        quickOptions={['Dinosaurs']}
        onPersonalize={jest.fn()}
        onNotNow={onNotNow}
        onDismiss={jest.fn()}
      />,
    );
    act(() => {
      findByAccessibilityLabel(tree, 'Not now').props.onPress();
    });
    expect(onNotNow).toHaveBeenCalledTimes(1);
  });

  it('shows an info button that explains why personalization is asked for', () => {
    const tree = renderer.create(
      <PersonalizationFeedCard
        childName="Leo"
        quickOptions={['Dinosaurs']}
        onPersonalize={jest.fn()}
        onNotNow={jest.fn()}
        onDismiss={jest.fn()}
      />,
    );
    act(() => {
      findByAccessibilityLabel(tree, 'Why we ask these questions').props.onPress();
    });
    const texts = tree.root
      .findAllByType(Text)
      .map(n => n.props.children)
      .flat();
    expect(texts).toContain(
      'Your optional answers help ENACT suggest tips that better match your child’s interests, current skills, and support needs. You can skip any question and update your answers later.',
    );
  });

  it('passes selected quick picks to onPersonalize', () => {
    const onPersonalize = jest.fn();
    const tree = renderer.create(
      <PersonalizationFeedCard
        childName="Leo"
        quickOptions={['Dinosaurs', 'Animals']}
        onPersonalize={onPersonalize}
        onNotNow={jest.fn()}
        onDismiss={jest.fn()}
      />,
    );
    act(() => {
      findByAccessibilityLabel(tree, 'Dinosaurs').props.onPress();
    });
    act(() => {
      findByAccessibilityLabel(tree, 'Personalize tips').props.onPress();
    });
    expect(onPersonalize).toHaveBeenCalledWith(['Dinosaurs']);
  });
});
