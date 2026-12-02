/**
 * @format
 */
import 'react-native';
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {TextInput} from 'react-native';
import {Dropdown} from 'react-native-element-dropdown';
import {describe, it, expect} from '@jest/globals';
import EditLocationModal from '../EditLocationModal';
import {SavedLocation} from '../../types';

const flushMicrotasks = () => act(async () => {
  await Promise.resolve();
});

describe('EditLocationModal', () => {
  const location: SavedLocation = {
    id: '42',
    name: 'Library',
    type: 'Library',
    description: 'Quiet reading corner',
    latitude: 1,
    longitude: 2,
  };

  it('prepopulates name, type, and description from the location prop', async () => {
    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderer.create(
        <EditLocationModal
          visible
          location={location}
          token="tok"
          onClose={() => {}}
          onSaved={async () => {}}
        />,
      );
    });
    await flushMicrotasks();

    const inputs = tree!.root.findAllByType(TextInput);
    const nameInput = inputs.find(n => n.props.placeholder === 'Location name');
    const descriptionInput = inputs.find(
      n => n.props.placeholder === 'Description (optional)',
    );
    expect(nameInput!.props.value).toBe('Library');
    expect(descriptionInput!.props.value).toBe('Quiet reading corner');

    const dropdown = tree!.root.findByType(Dropdown);
    expect(dropdown.props.value).toBe('Library');
  });

  it('prepopulates an empty description input when the location has none', async () => {
    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderer.create(
        <EditLocationModal
          visible
          location={{...location, description: null}}
          token="tok"
          onClose={() => {}}
          onSaved={async () => {}}
        />,
      );
    });
    await flushMicrotasks();

    const inputs = tree!.root.findAllByType(TextInput);
    const descriptionInput = inputs.find(
      n => n.props.placeholder === 'Description (optional)',
    );
    expect(descriptionInput!.props.value).toBe('');
  });
});
