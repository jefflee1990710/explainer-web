import { FileText } from "lucide-react";

// Document names remain visible in saved turns and while a failed turn is retried.
export function CanvasAgentDocuments({ documents }: {
  documents: readonly { url: string; name: string }[];
}) {
  return (
    <div className="flex flex-col gap-1">
      {documents.map((document, index) => (
        <span key={`${document.url}-${index}`} className="flex min-w-0 items-center gap-1.5 text-[12px] text-[#11141b]">
          <FileText aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span className="truncate" title={document.name}>{document.name}</span>
        </span>
      ))}
    </div>
  );
}
