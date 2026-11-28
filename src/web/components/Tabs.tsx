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
    <div aria-label={label} className="vh-tabs" role="tablist">
      {items.map((item) => (
        <button
          aria-selected={item.id === value}
          className="vh-tab"
          id={`tab-${item.id}`}
          key={item.id}
          onClick={() => onChange(item.id)}
          role="tab"
          type="button"
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
