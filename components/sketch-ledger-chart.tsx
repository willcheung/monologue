"use client";

import { useEffect, useRef } from "react";
import rough from "roughjs";
import { agentColor } from "@/lib/agent-colors";
import { agentSwatchOptions, chartSketch, ledgerBarOptions } from "@/lib/chart-sketch";
import { ledgerAgentKey } from "@/lib/ledger";

type AgentCount = { id?: string | null; name: string; count: number };
type Day = { key: string; weekday: string; dateLabel: string; count: number; agents: AgentCount[] };

const legendSketch = rough.generator();

export function SketchLedgerChart({ days, agents, periodLabel }: { days: Day[]; agents: AgentCount[]; periodLabel: string }) {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    svg.replaceChildren();
    const chart = rough.svg(svg);
    const colors = new Map(agents.map((agent, index) => [ledgerAgentKey(agent.id, agent.name), agentColor(index)]));
    const max = Math.max(1, ...days.map((day) => day.count));
    const baseline = 184;
    const plotHeight = 138;
    const barWidth = 24;
    const step = 50;
    const startX = (step - barWidth) / 2;

    svg.appendChild(chart.line(8, baseline, 342, baseline, { ...chartSketch, strokeWidth: 1.5, seed: 91 }));

    days.forEach((day, dayIndex) => {
      const x = startX + dayIndex * step;
      let bottom = baseline;
      if (day.count === 0) {
        svg.appendChild(chart.rectangle(x, baseline - 4, barWidth, 4, ledgerBarOptions(undefined, 700 + dayIndex)));
      } else {
        const thinSegments: SVGGElement[] = [];
        day.agents.forEach((agent, segmentIndex) => {
          const height = agent.count / max * plotHeight;
          const color = colors.get(ledgerAgentKey(agent.id, agent.name));
          const options = ledgerBarOptions(color, (dayIndex + 1) * 100 + segmentIndex, height);
          const segment = chart.rectangle(x, bottom - height, barWidth, height, options);
          if (options.strokeWidth < chartSketch.strokeWidth) thinSegments.push(segment);
          else svg.appendChild(segment);
          bottom -= height;
        });
        // Keep neighboring outlines from covering the thinnest fills.
        svg.append(...thinSegments);
      }

      const count = document.createElementNS("http://www.w3.org/2000/svg", "text");
      count.setAttribute("x", String(x + barWidth / 2));
      count.setAttribute("y", String(Math.max(16, bottom - 9)));
      count.setAttribute("class", "sketch-count");
      count.textContent = String(day.count);
      svg.appendChild(count);

      const weekday = document.createElementNS("http://www.w3.org/2000/svg", "text");
      weekday.setAttribute("x", String(x + barWidth / 2));
      weekday.setAttribute("y", "204");
      weekday.setAttribute("class", "sketch-weekday");
      weekday.textContent = day.weekday;
      svg.appendChild(weekday);

      const date = document.createElementNS("http://www.w3.org/2000/svg", "text");
      date.setAttribute("x", String(x + barWidth / 2));
      date.setAttribute("y", "222");
      date.setAttribute("class", "sketch-date");
      date.textContent = day.dateLabel;
      svg.appendChild(date);
    });
  }, [agents, days]);

  return <div className="sketch-ledger-chart">
    <svg ref={svgRef} viewBox="0 18 350 215" role="img" aria-label={`Hand-drawn completed actions by agent and day from ${periodLabel}`} />
    <div className="sketch-chart-legend">{agents.map((agent, index) => {
      const paths = legendSketch.toPaths(legendSketch.rectangle(1, 1, 14, 14, agentSwatchOptions(agentColor(index), 900 + index)));
      return <span key={ledgerAgentKey(agent.id, agent.name)}><svg viewBox="0 0 16 16" aria-hidden="true">
        {paths.map(path => <path key={path.stroke} d={path.d} stroke={path.stroke} strokeWidth={path.strokeWidth} fill={path.fill} />)}
      </svg>{agent.name}</span>;
    })}</div>
  </div>;
}
