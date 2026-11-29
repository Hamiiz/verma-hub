export interface TabItem {
  id: string;
  label: string;
}

export interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  label?: string;
}

export function Tabs({ items, value, onChange, label = 'Sections' }: TabsProps) {
  return (
    <div aria-label={label} className="vh-tabs" role="group">
      {items.map((item) => (
        <button
          aria-pressed={item.id === value}
          className="vh-tab"
          id={`tab-${item.id}`}
          key={item.id}
          onClick={() => onChange(item.id)}
          type="button"
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
