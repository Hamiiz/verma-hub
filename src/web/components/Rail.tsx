export interface RailProps {
  items: string[];
}

export function Rail({ items }: RailProps) {
  const renderGroup = (id: string) => (
    <div className="vh-rail__group" key={id}>
      {items.map((item) => (
        <span className="vh-rail__item" key={`${id}-${item}`}>
          {item}
        </span>
      ))}
    </div>
  );

  return (
    <div aria-hidden="true" className="vh-rail">
      <div className="vh-rail__track">
        {renderGroup('first')}
        {renderGroup('second')}
      </div>
    </div>
  );
}
