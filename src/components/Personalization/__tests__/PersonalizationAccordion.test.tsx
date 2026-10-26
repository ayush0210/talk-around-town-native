import 'react-native';
import React, {useState} from 'react';
import renderer, {act, ReactTestInstance, ReactTestRenderer} from 'react-test-renderer';
import {Text, TextInput} from 'react-native';
import {describe, it, expect} from '@jest/globals';
import PersonalizationAccordion from '../PersonalizationAccordion';
import {
  EMPTY_PERSONALIZATION_ANSWERS,
  PersonalizationAnswers,
} from '../../../types/personalization';
import {NEUTRAL_VALIDATION_MESSAGE} from '../../../utils/personalizationValidation';
import {SupportedChildAge} from '../../../data/personalizationOptionsByAge';
import {PersonalizationSectionKey} from '../../../types/personalization';

// Controlled wrapper so the accordion behaves as it would when actually used
// (parent owns the answers state).
const Harness: React.FC<{childAge: SupportedChildAge}> = ({childAge}) => {
  const [answers, setAnswers] = useState<PersonalizationAnswers>(EMPTY_PERSONALIZATION_ANSWERS);
  return (
    <PersonalizationAccordion
      childName="Leo"
      childAge={childAge}
      answers={answers}
      onChange={setAnswers}
    />
  );
};

const findByAccessibilityLabel = (
  tree: ReactTestRenderer,
  label: string,
): ReactTestInstance => tree.root.findAll(n => n.props?.accessibilityLabel === label)[0];

const pressLabel = (tree: ReactTestRenderer, label: string) => {
  act(() => {
    findByAccessibilityLabel(tree, label).props.onPress();
  });
};

const findAllText = (tree: ReactTestRenderer): string[] =>
  tree.root
    .findAllByType(Text)
    .map(n => n.props.children)
    .flat()
    .filter((c): c is string => typeof c === 'string');

describe('PersonalizationAccordion', () => {
  it('shows infant-appropriate skill options for "Under 1" (age 0)', () => {
    const tree = renderer.create(<Harness childAge={0} />);
    pressLabel(tree, 'What skills are you helping Leo learn right now?');
    const texts = findAllText(tree);
    expect(texts).toContain('Tummy time');
    expect(texts).not.toContain('Speaking in sentences');
  });

  it('changes skill options when the child’s age changes', () => {
    const tree = renderer.create(<Harness childAge={0} />);
    act(() => {
      tree.update(<Harness childAge={3} />);
    });
    pressLabel(tree, 'What skills are you helping Leo learn right now?');
    const texts = findAllText(tree);
    expect(texts).toContain('Speaking in sentences');
    expect(texts).not.toContain('Tummy time');
  });

  it('reflects a selected answer in the collapsed section summary', () => {
    const tree = renderer.create(<Harness childAge={2} />);
    // Favorites starts expanded by default.
    pressLabel(tree, 'Animals');
    // Collapse it.
    pressLabel(tree, "What are some of Leo's favorite things?");
    const texts = findAllText(tree);
    expect(texts.some(t => t.includes('Animals'))).toBe(true);
  });

  it('shows "No answer yet" for an untouched collapsed section', () => {
    const tree = renderer.create(<Harness childAge={2} />);
    const texts = findAllText(tree);
    // Skills/support-needs sections are collapsed by default and untouched.
    expect(texts).toContain('No answer yet');
  });

  it('clears conflicting support-need selections when "Prefer not to answer" is chosen', () => {
    const tree = renderer.create(<Harness childAge={2} />);
    pressLabel(
      tree,
      'Does Leo have developmental delays, disabilities, or other support needs that may affect how they learn?',
    );
    pressLabel(tree, 'Speech or language support');
    pressLabel(tree, 'Hearing impairment');
    pressLabel(tree, 'Prefer not to answer');

    const speechChip = findByAccessibilityLabel(tree, 'Speech or language support');
    expect(speechChip.props.accessibilityState.checked).toBe(false);
    expect(speechChip.props.accessibilityState.disabled).toBe(true);

    const preferNot = findByAccessibilityLabel(tree, 'Prefer not to answer');
    expect(preferNot.props.accessibilityState.checked).toBe(true);
  });

  it('shows a neutral validation message for blocked custom input', () => {
    const tree = renderer.create(<Harness childAge={2} />);
    const input = findByAccessibilityLabel(tree, 'FAVORITES — other, optional') as ReactTestInstance;
    act(() => {
      (input.props as any).onChangeText('email me at parent@example.com');
    });
    const texts = findAllText(tree);
    expect(texts).toContain(NEUTRAL_VALIDATION_MESSAGE);
  });

  it('accepts ordinary custom input without an error', () => {
    const tree = renderer.create(<Harness childAge={2} />);
    const input = findByAccessibilityLabel(tree, 'FAVORITES — other, optional') as ReactTestInstance;
    act(() => {
      (input.props as any).onChangeText('loves puzzles');
    });
    const texts = findAllText(tree);
    expect(texts).not.toContain(NEUTRAL_VALIDATION_MESSAGE);
  });
});

// Sanity check that TextInput is actually reachable via accessibilityLabel,
// guarding against the query silently matching nothing.
describe('test harness sanity', () => {
  it('finds the favorites "Other" input', () => {
    const tree = renderer.create(<Harness childAge={2} />);
    const input = findByAccessibilityLabel(tree, 'FAVORITES — other, optional');
    expect(input.type).toBe(TextInput);
  });
});

// Regression: a caregiver saved "Doing drugs" under Favorites, the backend
// rejected it, but the caregiver saw NO feedback at all — the rejection
// landed on the `favorites` section while a different section (e.g.
// supportNeeds) was the one actually expanded, and the error text only
// renders inside the currently-expanded section's body.
const HarnessWithServerErrors: React.FC<{
  childAge: SupportedChildAge;
  serverErrors?: Partial<Record<PersonalizationSectionKey, string | null>>;
}> = ({childAge, serverErrors}) => {
  const [answers, setAnswers] = useState<PersonalizationAnswers>(EMPTY_PERSONALIZATION_ANSWERS);
  return (
    <PersonalizationAccordion
      childName="Leo"
      childAge={childAge}
      answers={answers}
      onChange={setAnswers}
      serverErrors={serverErrors}
    />
  );
};

describe('server-rejected fields are actually visible (not silently swallowed)', () => {
  it('auto-expands a collapsed section when the backend rejects that section\'s answer', () => {
    const tree = renderer.create(<HarnessWithServerErrors childAge={3} />);
    // Collapse favorites (open by default) and open supportNeeds instead —
    // matches the reported scenario where a different section was open.
    pressLabel(tree, "What are some of Leo's favorite things?");
    pressLabel(
      tree,
      'Does Leo have developmental delays, disabilities, or other support needs that may affect how they learn?',
    );
    expect(findAllText(tree)).not.toContain('This response can’t be used for personalization. Please enter a child interest, learning goal, or support need.');

    // Simulate the PUT response coming back rejected for favorites.
    act(() => {
      tree.update(
        <HarnessWithServerErrors
          childAge={3}
          serverErrors={{
            favorites:
              'This response can’t be used for personalization. Please enter a child interest, learning goal, or support need.',
          }}
        />,
      );
    });

    const texts = findAllText(tree);
    expect(texts).toContain(
      'This response can’t be used for personalization. Please enter a child interest, learning goal, or support need.',
    );
  });

  it('clears once the caregiver edits that field, rather than staying stuck forever', () => {
    const tree = renderer.create(
      <HarnessWithServerErrors
        childAge={3}
        serverErrors={{favorites: 'This response can’t be used for personalization.'}}
      />,
    );
    expect(findAllText(tree)).toContain('This response can’t be used for personalization.');

    const input = findByAccessibilityLabel(tree, 'FAVORITES — other, optional') as ReactTestInstance;
    act(() => {
      (input.props as any).onChangeText('loves painting');
    });

    expect(findAllText(tree)).not.toContain('This response can’t be used for personalization.');
  });
});
