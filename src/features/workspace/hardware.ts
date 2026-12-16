export type HardwareKind =
  | "handle"
  | "hinge"
  | "concealedHinge"
  | "slide"
  | "telescopicSlide"
  | "telescopicSlide300"
  | "telescopicSlide350"
  | "telescopicSlide400"
  | "telescopicSlide450"
  | "telescopicSlide500"
  | "leg"
  | "bar";

export const hardwareLibrary = [
  { name: "Agarradera", kind: "handle" as const, icon: "⌁", width: 128, depth: 24, height: 24, color: "#b58b5a" },
  { name: "Bisagra", kind: "hinge" as const, icon: "⊙", width: 35, depth: 45, height: 18, color: "#9da5a2" },
  { name: "Bisagra oculta de cazoleta (35 mm)", kind: "concealedHinge" as const, icon: "⊙", width: 100, depth: 35, height: 110, color: "#aeb5b6" },
  { name: "Corredera de cajón", kind: "slide" as const, icon: "↔", width: 450, depth: 18, height: 12, color: "#929a9a" },
  { name: "Riel telescópico con balines · 30 cm", kind: "telescopicSlide300" as const, icon: "↔", width: 300, depth: 12, height: 45, color: "#aeb5b6" },
  { name: "Riel telescópico con balines · 35 cm", kind: "telescopicSlide350" as const, icon: "↔", width: 350, depth: 12, height: 45, color: "#aeb5b6" },
  { name: "Riel telescópico con balines · 40 cm", kind: "telescopicSlide400" as const, icon: "↔", width: 400, depth: 12, height: 45, color: "#aeb5b6" },
  { name: "Riel telescópico con balines · 45 cm", kind: "telescopicSlide450" as const, icon: "↔", width: 450, depth: 12, height: 45, color: "#aeb5b6" },
  { name: "Riel telescópico con balines · 50 cm", kind: "telescopicSlide500" as const, icon: "↔", width: 500, depth: 12, height: 45, color: "#aeb5b6" },
  { name: "Pata ajustable", kind: "leg" as const, icon: "⌑", width: 35, depth: 35, height: 100, color: "#707b79" },
  { name: "Tirador tipo barra", kind: "bar" as const, icon: "━", width: 192, depth: 18, height: 18, color: "#a48661" },
];
