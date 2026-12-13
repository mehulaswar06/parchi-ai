"use client";

import type { Patient, Prescription } from "./types";
import { calculateQuantity } from "./medicines/quantity";
import { DEMO_DOCTOR } from "./types";
import { languageName } from "./languages";

/** jsPDF core fonts are WinAnsi only — keep PDF text ASCII-safe. */
const safe = (s: string | null | undefined) =>
  (s ?? "-").replace(/(\d)([½¼¾])/g, "$1 $2").replace(/½/g, "1/2").replace(/¼/g, "1/4").replace(/¾/g, "3/4").replace(/·/g, "|").replace(/[—–]/g, "-").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\x20-\x7E]/g, "?");

export async function buildPrescriptionPdf(rx: Prescription, patient: Patient): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a5", orientation: "portrait" });
  const W = 148, H = 210, M = 10;
  const teal: [number, number, number] = [15, 76, 76];
  const emerald: [number, number, number] = [4, 120, 87];

  const watermark = () => {
    const anyDoc = doc as unknown as { GState: new (o: { opacity: number }) => unknown; setGState: (g: unknown) => void };
    anyDoc.setGState(new anyDoc.GState({ opacity: 0.12 }));
    doc.setFont("helvetica", "bold");
    doc.setFontSize(30);
    doc.setTextColor(200, 30, 30);
    doc.text("SAMPLE / NOT FOR", W / 2, H / 2 - 6, { align: "center", angle: 35 });
    doc.text("CLINICAL USE", W / 2 + 8, H / 2 + 12, { align: "center", angle: 35 });
    anyDoc.setGState(new anyDoc.GState({ opacity: 1 }));
  };

  // Header
  doc.setFillColor(...teal);
  doc.rect(0, 0, W, 24, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(DEMO_DOCTOR.clinic, M, 10);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text(`${DEMO_DOCTOR.clinicLine}  |  Generated with Parchi (synthetic data prototype)`, M, 16);
  doc.setFillColor(220, 38, 38);
  doc.roundedRect(W - M - 34, 5, 34, 7, 1.5, 1.5, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7);
  doc.text("SAMPLE - NOT FOR USE", W - M - 17, 9.6, { align: "center" });

  // Patient block
  let y = 32;
  doc.setTextColor(30, 41, 59);
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text("Patient", M, y);
  doc.setFont("helvetica", "normal");
  const sex = patient.sex === "F" ? "Female" : patient.sex === "M" ? "Male" : "Other";
  doc.text(`${safe(patient.name)}  |  ${patient.age ?? "-"} y  |  ${sex}  |  Pref. language: ${languageName(patient.language)}`, M + 16, y);
  y += 5;
  doc.setFont("helvetica", "bold");
  doc.text("Date", M, y);
  doc.setFont("helvetica", "normal");
  doc.text(`${new Date(rx.confirmation?.at ?? rx.updatedAt).toLocaleString("en-IN")}   |   Rx ID: ${rx.id}`, M + 16, y);
  y += 5;
  doc.setFont("helvetica", "bold");
  doc.text("Dx / C/o", M, y);
  doc.setFont("helvetica", "normal");
  const dx = doc.splitTextToSize(safe(rx.draft.diagnosis ?? "Not recorded"), W - 2 * M - 16);
  doc.text(dx, M + 16, y);
  y += dx.length * 4 + 3;
  doc.setDrawColor(...emerald);
  doc.setLineWidth(0.4);
  doc.line(M, y, W - M, y);
  y += 7;

  // Rx table
  doc.setFont("times", "bolditalic");
  doc.setFontSize(18);
  doc.setTextColor(...emerald);
  doc.text("Rx", M, y);
  y += 5;
  const cols = [
    { h: "Medicine", w: 30 }, { h: "Strength", w: 16 }, { h: "Dose", w: 14 }, { h: "Frequency", w: 28 }, { h: "Food", w: 18 }, { h: "Days", w: 9 }, { h: "Total", w: 13 },
  ];
  doc.setFillColor(236, 253, 245);
  doc.rect(M, y - 3.5, W - 2 * M, 6, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...teal);
  let x = M + 1;
  cols.forEach((c) => { doc.text(c.h, x, y); x += c.w; });
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setTextColor(30, 41, 59);
  rx.draft.medicines.forEach((m, i) => {
    const q = calculateQuantity(m);
    const total = q.status === "calculated" ? safe(q.totalLabel) : "-";
    const cells = [`${i + 1}. ${safe(m.name)}`, safe(m.strength), safe(m.dose), safe(m.frequency), safe(m.timing ?? "Not specified"), m.duration_days ? String(m.duration_days) : "-", total];
    const wrapped = cells.map((c, j) => doc.splitTextToSize(c, cols[j].w - 2) as string[]);
    const rows = Math.max(...wrapped.map((w) => w.length));
    x = M + 1;
    wrapped.forEach((w, j) => { doc.text(w, x, y); x += cols[j].w; });
    y += rows * 3.6 + 2.5;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(M, y - 2, W - M, y - 2);
  });
  if (!rx.draft.medicines.length) { doc.text("No medicines prescribed.", M + 1, y); y += 6; }

  // Advice + follow up
  y += 3;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text("Instructions", M, y);
  y += 4.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  (rx.draft.advice.length ? rx.draft.advice : ["None recorded."]).forEach((a) => {
    const lines = doc.splitTextToSize(`- ${safe(a)}`, W - 2 * M);
    doc.text(lines, M + 1, y);
    y += lines.length * 4;
  });
  y += 2;
  doc.setFont("helvetica", "bold");
  doc.text("Follow-up:", M, y);
  doc.setFont("helvetica", "normal");
  doc.text(rx.draft.follow_up_days ? `after ${rx.draft.follow_up_days} days` : "Not specified", M + 18, y);

  // Doctor confirmation footer
  const fy = H - 30;
  doc.setDrawColor(...teal);
  doc.setLineWidth(0.3);
  doc.line(M, fy, W - M, fy);
  doc.setFontSize(8);
  doc.setFont("helvetica", "bold");
  doc.text(`Reviewed & confirmed by: ${safe(rx.confirmation?.doctorName)}`, M, fy + 5);
  doc.setFont("helvetica", "normal");
  doc.text(safe(rx.confirmation?.doctorLabel), M, fy + 9);
  doc.text(`Confirmation time: ${rx.confirmation ? new Date(rx.confirmation.at).toLocaleString("en-IN") : "-"}  |  Content fingerprint: ${rx.confirmation?.fingerprint ?? "-"}`, M, fy + 13);
  doc.setFontSize(6.5);
  doc.setTextColor(100, 116, 139);
  doc.text("Demo confirmation record only - NOT a legally valid electronic signature. Parchi records the doctor's words;", M, fy + 18);
  doc.text("it does not diagnose or prescribe. Synthetic data prototype. Not for clinical use.", M, fy + 21.5);

  watermark();
  return doc.output("blob");
}
