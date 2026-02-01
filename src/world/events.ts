export type WorldEvent =
  | { type: "SPAWN_BOX"; id: string; position: [number, number, number] }
  | { type: "SPAWN_SPHERE"; id: string; position: [number, number, number] }
  | { type: "REMOVE_OBJECT"; id: string }
  | { type: "RESET_SCENE" };

  import { Scene, MeshBuilder, Vector3, AbstractMesh } from "@babylonjs/core";

export function applyEvent(
  scene: Scene,
  registry: Record<string, AbstractMesh>,
  event: WorldEvent
) {
  switch (event.type) {
    case "SPAWN_BOX": {
      const mesh = MeshBuilder.CreateBox(event.id, { size: 1 }, scene);
      mesh.position = new Vector3(...event.position);
      mesh.checkCollisions = true;
      mesh.isPickable = true;
      registry[event.id] = mesh;
      break;
    }

    case "SPAWN_SPHERE": {
      const mesh = MeshBuilder.CreateSphere(event.id, { diameter: 1 }, scene);
      mesh.position = new Vector3(...event.position);
      mesh.checkCollisions = true;
      mesh.isPickable = true;
      registry[event.id] = mesh;
      break;
    }

    case "REMOVE_OBJECT": {
      registry[event.id]?.dispose();
      delete registry[event.id];
      break;
    }
  }
}
