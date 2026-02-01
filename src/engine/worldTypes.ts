export type WorldObject = {
    id: string;
    type: "box" | "sphere";
    color?: string;
    position: [number, number, number];
  };
  
  export type WorldState = {
    agentStart: [number, number, number];
    objects: WorldObject[];
  };
  