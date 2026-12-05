import { View } from 'react-native';
import { useGoalCategoriesStore } from '@/store/goalCategoriesStore';
import { useGoalStore } from '@/store/goalStore';
import { space } from '@/utils/theme';
import { Chip, ColorChip } from './Chip';

// Goal chips, most important first, each marked with its category colour. Renders nothing
// when there are no goals, so users without goals never see the field.
export function GoalPicker({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const goals = useGoalStore((s) => s.goals);
  const categories = useGoalCategoriesStore((s) => s.categories);
  if (!goals.length) return null;

  // Active goals, plus the current one even when it is paused or done.
  const shown = goals
    .filter((g) => g.status === 'active' || g.id === value)
    .sort((a, b) => b.importance - a.importance || a.name.localeCompare(b.name));

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
      <Chip label="No goal" selected={value == null} onPress={() => onChange(null)} />
      {shown.map((g) => {
        const color = categories.find((cat) => cat.id === g.category_id)?.color;
        return color ? (
          <ColorChip
            key={g.id}
            label={g.name}
            color={color}
            selected={g.id === value}
            icon={g.id === value ? 'checkmark' : undefined}
            onPress={() => onChange(g.id)}
          />
        ) : (
          <Chip
            key={g.id}
            label={g.name}
            selected={g.id === value}
            onPress={() => onChange(g.id)}
          />
        );
      })}
    </View>
  );
}
