import React, {useState} from 'react';
import {Modal, Pressable, StyleSheet, Text, TouchableOpacity} from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';

const INFO_TEXT =
  'Your optional answers help ENACT suggest tips that better match your child’s interests, current skills, and support needs. You can skip any question and update your answers later.';

// Info icon + small modal explanation, meant to sit beside a screen title.
const PersonalizationInfoModal: React.FC = () => {
  const [visible, setVisible] = useState(false);

  return (
    <>
      <TouchableOpacity
        onPress={() => setVisible(true)}
        hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}
        accessibilityRole="button"
        accessibilityLabel="Why we ask these questions"
        style={styles.iconButton}>
        <MaterialIcons name="info-outline" size={20} color="#57606A" />
      </TouchableOpacity>

      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
        <Pressable style={styles.overlay} onPress={() => setVisible(false)}>
          <Pressable style={styles.card} onPress={() => {}}>
            <Text style={styles.title}>Why we ask</Text>
            <Text style={styles.body}>{INFO_TEXT}</Text>
            <TouchableOpacity
              style={styles.closeButton}
              onPress={() => setVisible(false)}
              accessibilityRole="button">
              <Text style={styles.closeButtonText}>Got it</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
};

export default PersonalizationInfoModal;

const styles = StyleSheet.create({
  iconButton: {padding: 4},
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
  },
  title: {fontSize: 16, fontWeight: '800', color: '#1F2328', marginBottom: 8},
  body: {fontSize: 14, lineHeight: 20, color: '#444C56'},
  closeButton: {
    marginTop: 18,
    height: 42,
    borderRadius: 10,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButtonText: {color: '#FFFFFF', fontSize: 14, fontWeight: '700'},
});
