import "../styles.css";
import { BUILDS, type BuildStatus, type QuantBuild } from "../data/models";
import { $, esc } from "../util";

const STATUS: Record<BuildStatus, { label: string; cls: string }> = {
  attested: { label: "Attested", cls: "signed" },
  building: { label: "Building", cls: "tracked" },
  planned: { label: "Planned", cls: "neutral" },
};

const ORDER: BuildStatus[] = ["attested", "building", "planned"];

function row(b: QuantBuild): string {
  const status = STATUS[b.status];
  const output = b.build
    ? `<a href="https://huggingface.co/${esc(b.build.repo)}">${esc(b.build.repo)}</a>
       <span class="sub" title="Release fingerprint">${esc(b.build.fingerprint.slice(0, 16))}…</span>`
    : `<span class="sub">Not published</span>`;
  return `<tr>
    <td>${esc(b.model)}<span class="sub"><a href="https://huggingface.co/${esc(b.base)}">${esc(b.base)}</a></span></td>
    <td><span class="mono">${esc(b.quant)}</span><span class="sub">${esc(b.format)} · ${esc(b.tool)}</span></td>
    <td>${output}</td>
    <td><span class="status ${status.cls}">${status.label}</span></td>
  </tr>`;
}

const sorted = [...BUILDS].sort(
  (a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.model.localeCompare(b.model),
);

$("#builds tbody").innerHTML = sorted.map(row).join("");

const attested = BUILDS.filter((b) => b.status === "attested").length;
$("#builds-count").textContent = `${attested} of ${BUILDS.length} builds attested`;
