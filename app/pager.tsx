"use client";
import { useState } from "react";

// Keep the complete desk for cross-links, counts and existing search filters.
export function usePager() {
  const [cursor, setCursor] = useState({ key: "", index: 0 });
  return function paginate<T>(list: T[], filters: unknown[], size: number, name: string) {
    const key = JSON.stringify(filters);
    const last = Math.ceil(list.length / size) - 1;
    const index = key === cursor.key ? Math.max(0, Math.min(last, cursor.index)) : 0;
    const start = index * size;
    const rows = list.slice(start, start + size);
    return {
      rows,
      controls: last > 0 && (
        <div className="row list-pages" role="group" aria-label={name + " pages"}>
          <button type="button" disabled={index === 0}
            onClick={() => setCursor({ key, index: index - 1 })}>Previous</button>
          <small aria-live="polite">{start + 1}–{start + rows.length} of {list.length}</small>
          <button type="button" disabled={index === last}
            onClick={() => setCursor({ key, index: index + 1 })}>Next</button>
        </div>
      ),
    };
  };
}
