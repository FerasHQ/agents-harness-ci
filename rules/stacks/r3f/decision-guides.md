# 3D: decision guides

> The principle is fixed; the method is chosen per project. The prepare step asks, and the
> project's choice is written into its own rules.

- **Model budgets:** a single item on a web page follows the Khronos web targets (3 MB, 250,000
  triangles, 2K textures on desktop; 150,000 triangles on mobile); a whole scene (a building, a
  level) may reach 10 MB and 500,000 triangles on desktop, measured on the target devices.
- **Geometry compression:** Draco by default (`gltf-transform optimize` defaults to meshopt, so it
  runs with `--compress draco`); meshopt where a measurement on the target devices shows it loads
  faster or the model animates.
