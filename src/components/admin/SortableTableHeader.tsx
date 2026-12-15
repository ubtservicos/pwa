import React from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import type { TableSortDirection } from "@/hooks/useTableSort";

export interface SortableTableHeaderProps<K extends string = string> {
  label: string;
  sortKey: K;
  activeKey: string;
  direction: TableSortDirection;
  onSort: (key: K) => void;
  align?: "left" | "center" | "right";
  className?: string;
  style?: React.CSSProperties;
  testId?: string;
}

export function SortableTableHeader<K extends string = string>({
  label,
  sortKey,
  activeKey,
  direction,
  onSort,
  align = "left",
  className = "",
  style,
  testId,
}: SortableTableHeaderProps<K>) {
  const isActive = activeKey === sortKey;
  const justifyClass =
    align === "right" ? "justify-end" : align === "center" ? "justify-center" : "justify-start";

  return (
    <th
      className={className}
      style={{
        textAlign: align,
        ...style,
      }}
      aria-sort={isActive ? (direction === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        data-testid={testId ?? `sort-header-${sortKey}`}
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1.5 whitespace-nowrap bg-transparent border-0 p-0 cursor-pointer uppercase tracking-wider font-inherit text-inherit transition-colors ${justifyClass} ${
          isActive ? "text-[#00E676]" : "hover:text-zinc-200"
        }`}
        style={{
          color: isActive ? "#00E676" : undefined,
          fontSize: "inherit",
          fontWeight: "inherit",
          fontFamily: "inherit",
          letterSpacing: "inherit",
        }}
      >
        <span>{label}</span>
        {!isActive ? (
          <ArrowUpDown className="w-3 h-3 opacity-50 shrink-0" />
        ) : direction === "asc" ? (
          <ArrowUp className="w-3 h-3 text-[#00E676] shrink-0" />
        ) : (
          <ArrowDown className="w-3 h-3 text-[#00E676] shrink-0" />
        )}
      </button>
    </th>
  );
}

export default SortableTableHeader;
