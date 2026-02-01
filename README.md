## Interactive Grounded LLM Planning Environment

This project is an interactive 3D sandbox for **grounded natural-language planning**, inspired by *Language Models as Zero-Shot Planners*.  
It connects natural language commands to **explicit action traces** executed by an embodied agent in a simulated world.

### Core Features
- **Embodied 3D World (Babylon.js)**
  - First-person agent with physics, collisions, and object interaction
  - Multiple scene presets (e.g., kitchen, office) with runtime switching
- **Grounded Action Execution**
  - Natural language commands are parsed into symbolic actions (MOVE_TO, PICKUP, DROP)
  - Actions execute step-by-step with visual feedback and delays
- **Action Trace & Replay**
  - Live action queue + completed trace panel
  - Full command replay support for debugging and evaluation
- **Grounding & Selection Feedback**
  - Object highlighting for inferred targets, execution, success, and selection
  - Click-to-select with explicit state tracking
- **Runtime World Mutation**
  - Spawn/remove objects during execution to stress-test grounding
- **Metrics & Evaluation**
  - Tracks parse failures, average actions per command, pickup success rate
  - Maintains command and execution history

### Example Commands
pick up box
go to sphere
drop

### Why This Matters
This environment bridges **LLM reasoning** and **physical feasibility**, making planning failures, grounding ambiguity, and execution errors *visible and measurable*.  
It serves as a lightweight testbed for research in:
- Language-conditioned planning
- Grounding and affordance learning
- Human-in-the-loop evaluation of agent behavior

### Tech Stack
- **Frontend / Simulation:** React, TypeScript, Babylon.js
- **Planning:** Rule-based NL parsing → symbolic action traces
- **Architecture:** Explicit world state, action queue, replay logging
