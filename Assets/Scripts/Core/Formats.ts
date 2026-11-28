// Pitch formats Chalkline can set out. Every number is from a published source, cited per format.
//
// Conventions (IFAB Law 1): lines belong to the areas they bound, and measurements are taken
// from the outside of the lines. A box's width runs along the goal line, its depth into the pitch.

export type FormatId = "5v5" | "7v7" | "9v9" | "11v11";

/** The FA's recommended colours for each format when pitches are marked over one another. */
export type LineColour = "red" | "yellow" | "blue" | "white";

export interface Box {
  widthM: number;
  depthM: number;
}

export interface PitchFormat {
  id: FormatId;
  label: string;
  ages: string;
  lengthM: number;
  widthM: number;
  /** Safety area recommended around the pitch, each side. */
  runOffM: number;
  penaltyArea: Box | null;
  goalArea: Box | null;
  /** From the goal line to the penalty mark. */
  penaltyMarkM: number | null;
  /** Centre circle radius, to the outside of the line. */
  centreCircleM: number | null;
  /** Arc radius from the penalty mark, drawn outside the penalty area. */
  penaltyArcM: number | null;
  /** Corner arc radius inside the field from each corner. */
  cornerArcM: number | null;
  goal: { widthM: number; heightM: number };
  colour: LineColour;
  source: string;
}

const FA_GUIDE = "FA Guide to Pitch and Goalpost Dimensions (Appendix 2, pitch layouts)";
const IFAB = "IFAB Laws of the Game, Law 1 The Field of Play; FA recommended adult size 100 x 64 m";

export const FORMATS: Record<FormatId, PitchFormat> = {
  "5v5": {
    id: "5v5",
    label: "5v5 mini soccer",
    ages: "U7 and U8",
    lengthM: 37,
    widthM: 27,
    runOffM: 3,
    penaltyArea: { widthM: 15, depthM: 8 },
    goalArea: null,
    penaltyMarkM: 6,
    centreCircleM: null,
    penaltyArcM: null,
    cornerArcM: null,
    goal: { widthM: 3.66, heightM: 1.83 },
    colour: "red",
    source: FA_GUIDE,
  },
  "7v7": {
    id: "7v7",
    label: "7v7 mini soccer",
    ages: "U9 and U10",
    lengthM: 55,
    widthM: 37,
    runOffM: 3,
    penaltyArea: { widthM: 16, depthM: 9 },
    goalArea: null,
    penaltyMarkM: 7,
    centreCircleM: null,
    penaltyArcM: null,
    cornerArcM: null,
    goal: { widthM: 3.66, heightM: 1.83 },
    colour: "yellow",
    source: FA_GUIDE,
  },
  "9v9": {
    id: "9v9",
    label: "9v9 youth",
    ages: "U11 and U12",
    lengthM: 73,
    widthM: 46,
    runOffM: 3,
    penaltyArea: { widthM: 29, depthM: 12 },
    goalArea: { widthM: 13, depthM: 4 },
    penaltyMarkM: 8,
    centreCircleM: 6,
    penaltyArcM: 6,
    cornerArcM: null,
    goal: { widthM: 4.88, heightM: 2.13 },
    colour: "blue",
    source: FA_GUIDE,
  },
  "11v11": {
    id: "11v11",
    label: "11v11 full size",
    ages: "adult",
    lengthM: 100,
    widthM: 64,
    runOffM: 3,
    // Law 1 measures 16.5 m and 5.5 m from the inside of each 7.32 m goal: 7.32 + 2 x 16.5 = 40.32.
    penaltyArea: { widthM: 7.32 + 2 * 16.5, depthM: 16.5 },
    goalArea: { widthM: 7.32 + 2 * 5.5, depthM: 5.5 },
    penaltyMarkM: 11,
    centreCircleM: 9.15,
    penaltyArcM: 9.15,
    cornerArcM: 1,
    goal: { widthM: 7.32, heightM: 2.44 },
    colour: "white",
    source: IFAB,
  },
};

/** Law 1 limits for a non-international 11v11 field. */
export const LAW1_LIMITS = { lengthM: [90, 120] as const, widthM: [45, 90] as const };

/** Football Foundation guidance for recreational pitches. */
export const LINE_WIDTH_CM = 10;
export const TOLERANCE_CM = 5;
/** Law 1 maximum line width. */
export const MAX_LINE_WIDTH_CM = 12;

/** A full-size pitch with a custom length and width inside the Law 1 limits. */
export function customFullSize(lengthM: number, widthM: number): PitchFormat {
  const [lMin, lMax] = LAW1_LIMITS.lengthM;
  const [wMin, wMax] = LAW1_LIMITS.widthM;
  if (lengthM < lMin || lengthM > lMax) throw new Error(`Length ${lengthM} m is outside Law 1 (${lMin} to ${lMax} m)`);
  if (widthM < wMin || widthM > wMax) throw new Error(`Width ${widthM} m is outside Law 1 (${wMin} to ${wMax} m)`);
  if (widthM >= lengthM) throw new Error("The touchline must be longer than the goal line");
  return { ...FORMATS["11v11"], lengthM, widthM };
}
