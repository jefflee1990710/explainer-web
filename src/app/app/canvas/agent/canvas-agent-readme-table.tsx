import type { ReactNode } from "react";

export type ReadmeTableAlign = "left" | "center" | "right";

function alignClass(align: ReadmeTableAlign | undefined): string {
  if (align === "center") return "text-center";
  if (align === "right") return "text-right";
  return "text-left";
}

// Compact GFM table for the narrow assistant dock. Long cells wrap instead of becoming one long line.
export function CanvasAgentReadmeTable({
  headers,
  align,
  rows,
  renderCell,
}: {
  headers: readonly string[];
  align: readonly ReadmeTableAlign[];
  rows: readonly (readonly string[])[];
  renderCell: (text: string) => ReactNode;
}) {
  return (
    <div className="max-w-full overflow-x-auto rounded-lg border border-white/10">
      <table className="w-full border-collapse text-left text-[12px] leading-4">
        <thead className="bg-white/5">
          <tr>
            {headers.map((header, column) => (
              <th
                key={column}
                scope="col"
                className={`min-w-16 border-b border-white/10 px-2 py-1.5 align-top font-semibold text-white ${alignClass(align[column])}`}
              >
                {renderCell(header)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-b border-white/10 last:border-b-0">
              {headers.map((_, column) => (
                <td
                  key={column}
                  className={`min-w-16 px-2 py-1.5 align-top text-white/85 ${alignClass(align[column])}`}
                >
                  {renderCell(row[column] ?? "")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
