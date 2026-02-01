type Props = {
    onEvent: (e: any) => void;
  };
  
  export default function EventPanel({ onEvent }: Props) {
    return (
      <div style={{
        position: "fixed",
        top: 20,
        left: 20,
        background: "rgba(0,0,0,0.7)",
        padding: 12,
        borderRadius: 6,
        color: "white"
      }}>
        <div><b>Events</b></div>
        <button onClick={() =>
          onEvent({ type: "SPAWN_BOX", id: "box_" + Date.now(), position: [0, 0.5, 0] })
        }>
          Spawn Box
        </button>
        <br />
        <button onClick={() =>
          onEvent({ type: "SPAWN_SPHERE", id: "sphere_" + Date.now(), position: [1, 0.5, 1] })
        }>
          Spawn Sphere
        </button>
      </div>
    );
  }
  