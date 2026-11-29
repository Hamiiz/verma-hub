import { Button } from './Button';

interface OptionChipsProps {
  label: string;
  options: readonly string[];
  value: readonly string[];
  onChange: (next: string[]) => void;
}

export function OptionChips({ label, options, value, onChange }: OptionChipsProps) {
  return (
    <div className="vh-choice" role="group" aria-label={label}>
      {options.map((option) => {
        const selected = value.includes(option);
        return (
          <Button
            aria-pressed={selected}
            key={option}
            onClick={() =>
              onChange(
                selected ? value.filter((item) => item !== option) : [...value, option],
              )
            }
            variant="ghost"
          >
            {option}
          </Button>
        );
      })}
    </div>
  );
}
