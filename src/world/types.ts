export type WorldObject = {
    id: string;
    type: "box" | "sphere";
    position: [number, number, number];
  };
  
  export type WorldState = {
    agentStart: [number, number, number];
    objects: WorldObject[];
  };
  