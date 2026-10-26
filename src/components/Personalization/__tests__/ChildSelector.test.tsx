import 'react-native';
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {describe, it, expect, jest} from '@jest/globals';
import ChildSelector from '../ChildSelector';
import {Child} from '../../../services/ChildrenInfoService';

const findByAccessibilityLabel = (tree: renderer.ReactTestRenderer, label: string) =>
  tree.root.findAll(n => n.props?.accessibilityLabel === label)[0];

describe('ChildSelector', () => {
  it('shows an empty state with an add-child action when there are no children', () => {
    const onAddChild = jest.fn();
    const tree = renderer.create(
      <ChildSelector children={[]} selectedChildId={null} onSelect={jest.fn()} onAddChild={onAddChild} />,
    );
    expect(tree.root.findByProps({children: 'No children on this account yet'})).toBeTruthy();
    act(() => {
      findByAccessibilityLabel(tree, 'Add a child').props.onPress();
    });
    expect(onAddChild).toHaveBeenCalledTimes(1);
  });

  it('shows the single child\'s name/age without an interactive selector', () => {
    const child: Child = {id: 1, nickname: 'Leo', date_of_birth: '2023-01-01', age: 2};
    const tree = renderer.create(
      <ChildSelector children={[child]} selectedChildId={1} onSelect={jest.fn()} />,
    );
    expect(tree.root.findByProps({children: 'Leo'})).toBeTruthy();
    expect(tree.root.findByProps({children: '2 years'})).toBeTruthy();
  });

  it('renders a selectable chip per child and calls onSelect', () => {
    const children: Child[] = [
      {id: 1, nickname: 'Leo', date_of_birth: '2023-01-01', age: 2},
      {id: 2, nickname: 'Maya', date_of_birth: '2025-01-01', age: 0},
    ];
    const onSelect = jest.fn();
    const tree = renderer.create(
      <ChildSelector children={children} selectedChildId={1} onSelect={onSelect} />,
    );
    act(() => {
      findByAccessibilityLabel(tree, 'Maya, Under 1').props.onPress();
    });
    expect(onSelect).toHaveBeenCalledWith(2);
  });
});
