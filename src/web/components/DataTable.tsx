import type { ReactNode } from 'react';
import { COPY } from '../lib/copy';
import { EmptyState } from './States';

export interface DataColumn<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
}

export interface DataTableProps<T> {
  columns: DataColumn<T>[];
  rows: T[];
  getRowKey: (row: T) => string | number;
  emptyTitle?: string;
}

export function DataTable<T>({ columns, rows, getRowKey, emptyTitle = COPY.empty }: DataTableProps<T>) {
  if (rows.length === 0) return <EmptyState title={emptyTitle} />;

  return (
    <div className="vh-data">
      <table>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col">
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={getRowKey(row)}>
              {columns.map((column) => (
                <td data-label={column.header} key={column.key}>
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
