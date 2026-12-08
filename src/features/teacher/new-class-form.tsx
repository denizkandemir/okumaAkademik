import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { createClass } from './teacher-service';
import type { TeacherClass } from './types';

import { AppText } from '@/design/components/app-text';
import { Button } from '@/design/components/button';
import { Card } from '@/design/components/card';
import { FeedbackPanel } from '@/design/components/feedback-panel';
import { TextField } from '@/design/components/text-field';
import { GradePicker } from '@/features/auth/grade-picker';
import type { Grade } from '@/features/auth/types';
import { pickFieldErrors } from '@/features/auth/validation';
import { ApiError } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';

const MAX_NAME_LENGTH = 40;

type NewClassFormProps = {
  onCreated: (created: TeacherClass) => void;
  onCancel: () => void;
};

/** Yeni sınıf: ad (zorunlu, en fazla 40 karakter) ve isteğe bağlı sınıf düzeyi. */
export function NewClassForm({ onCreated, onCancel }: NewClassFormProps) {
  const [name, setName] = useState('');
  const [gradeLevel, setGradeLevel] = useState<Grade | null>(null);
  const [nameError, setNameError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    if (saving) return;
    const trimmed = name.trim();
    setFormError(null);
    if (!trimmed) {
      setNameError('Sınıfın adını yazın.');
      return;
    }
    setNameError(undefined);
    setSaving(true);
    try {
      onCreated(await createClass({ name: trimmed, gradeLevel }));
    } catch (error) {
      const fieldErrors = pickFieldErrors(
        error instanceof ApiError ? error.fieldErrors : undefined,
        ['name', 'gradeLevel'] as const,
      );
      if (fieldErrors?.name) setNameError(fieldErrors.name);
      else setFormError(fieldErrors?.gradeLevel ?? getErrorMessage(error));
      setSaving(false);
    }
  };

  return (
    <Card style={styles.card}>
      <AppText variant="heading" accessibilityRole="header">
        Yeni sınıf
      </AppText>
      <TextField
        label="Sınıfın adı"
        placeholder="Ör. 4-A Okuma"
        maxLength={MAX_NAME_LENGTH}
        value={name}
        onChangeText={setName}
        error={nameError}
        helper="Öğrenciler bu adı görür."
        autoCapitalize="sentences"
        returnKeyType="done"
        onSubmitEditing={handleSubmit}
      />
      <GradePicker
        label="Sınıf düzeyi (isteğe bağlı)"
        value={gradeLevel}
        onChange={setGradeLevel}
        onClear={() => setGradeLevel(null)}
      />
      {formError ? <FeedbackPanel tone="wrong" title="Oluşturulamadı" text={formError} /> : null}
      <View style={styles.buttons}>
        <Button
          title="OLUŞTUR"
          accessibilityLabel="Sınıfı oluştur"
          loading={saving}
          onPress={handleSubmit}
        />
        <Button title="VAZGEÇ" variant="secondary" onPress={onCancel} disabled={saving} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 16,
  },
  buttons: {
    gap: 12,
  },
});
