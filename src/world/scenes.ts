import type { WorldState } from "./types";

export const SCENES: Record<string, WorldState> = {
  kitchen: {
    agentStart: [0, 1.6, -4],
    objects: [
      { id: "box_red", type: "box", position: [1, 0.5, 1] },
      { id: "sphere_blue", type: "sphere", position: [-1, 0.5, 2] }
    ]
  },

  office: {
    agentStart: [0, 1.6, -5],
    objects: [
      { id: "box_gray", type: "box", position: [0, 0.5, 2] }
    ]
  }
};
