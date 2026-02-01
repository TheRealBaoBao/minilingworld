import { Scene, MeshBuilder, Vector3 } from "@babylonjs/core";
import type { WorldState } from "./worldTypes";
import { objectRegistry } from "./registry";

export function loadWorld(scene: Scene, world: WorldState) {
  for (const obj of world.objects) {
    let mesh;

    if (obj.type === "box") {
      mesh = MeshBuilder.CreateBox(obj.id, { size: 1 }, scene);
    } else {
      mesh = MeshBuilder.CreateSphere(obj.id, { diameter: 1 }, scene);
    }

    mesh.position = new Vector3(...obj.position);
    mesh.checkCollisions = true;

    objectRegistry[obj.id] = mesh;
  }
}
