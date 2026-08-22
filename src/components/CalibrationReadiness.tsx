import { probabilityGate, type CalibrationReport } from "@/calibration/confidence-calibration";

interface Props {
  report?: CalibrationReport | null;
}

export default function CalibrationReadiness({ report }: Props) {
  const gate = probabilityGate(report);
  return (
    <div className="mt-2 rounded border border-slate-800 px-2 py-1 text-[10px] text-slate-400">
      {gate.allowed ? "Dữ liệu cũ đã đủ để đối chiếu mức độ rõ." : "Chưa có đủ kết quả cũ để kết luận."}
    </div>
  );
}
