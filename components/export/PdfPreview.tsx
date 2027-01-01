"use client";

import dynamic from "next/dynamic";
import type { ReportModel } from "@/lib/export/build-report-spec";

interface Props {
  model: ReportModel;
}

// Both PDFViewer and SizingPdfDocument must load together from the same
// @react-pdf/renderer instance — separate dynamic() calls break PDFViewer's
// child type check and produce "X is not a function" at runtime.
const PdfPreviewInner = dynamic(
  async () => {
    const { PDFViewer } = await import("@react-pdf/renderer");
    const { SizingPdfDocument } = await import("@/lib/export/pdf");

    function Inner({ model }: Props) {
      return (
        <PDFViewer width="100%" height={700} className="rounded border border-[var(--border-default)]">
          <SizingPdfDocument model={model} />
        </PDFViewer>
      );
    }
    return Inner;
  },
  { ssr: false, loading: () => <div className="h-[700px] rounded border border-[var(--border-default)] flex items-center justify-center text-sm text-[var(--text-secondary)]">Loading preview…</div> }
);

export function PdfPreview({ model }: Props) {
  return <PdfPreviewInner model={model} />;
}
