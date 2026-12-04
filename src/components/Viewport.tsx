import { useEffect, useRef } from "react";
import { Stage, SectionAxis } from "../render/Stage";
import type { BuildResult } from "../engine/types";

interface Props {
  result: BuildResult | null;
  keepView: boolean;
  wire: boolean;
  ao: boolean;
  section: { on: boolean; axis: SectionAxis; t: number };
  explode: number;
  onStage: (s: Stage | null) => void;
}

export default function Viewport({ result, keepView, wire, ao, section, explode, onStage }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);

  useEffect(() => {
    const s = new Stage(host.current!);
    stage.current = s;
    onStage(s);
    return () => {
      s.dispose();
      stage.current = null;
      onStage(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!stage.current) return;
    if (result) {
      stage.current.setExplode(explode);
      stage.current.setModel(result, keepView);
    } else stage.current.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  useEffect(() => { stage.current?.setWireframe(wire); }, [wire, result]);
  useEffect(() => { stage.current?.setAO(ao); }, [ao]);
  useEffect(() => { stage.current?.setSection(section.on, section.axis, section.t); }, [section.on, section.axis, section.t, result]);
  useEffect(() => { stage.current?.setExplode(explode); }, [explode]);

  return <div ref={host} className="absolute inset-0" />;
}
