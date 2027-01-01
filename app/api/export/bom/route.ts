export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { getProject } from "@/lib/db/projects";
import { extractReportModel, toBomExport } from "@/lib/export/report-model";
import { buildServerCatalogSnapshot } from "@/lib/catalogs/server-catalog";
import { buildExportFilename } from "@/lib/export/filename";

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("projectId");
  if (!id) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  const project = getProject(id);
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const catalog = buildServerCatalogSnapshot();
  const bom = toBomExport(extractReportModel(project, catalog));

  return new NextResponse(JSON.stringify(bom, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="${buildExportFilename(project.name, "bom", "json")}"`,
    },
  });
}
