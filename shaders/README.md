# shaders/

Host-side GLSL sources for ZperSwitch's own Vulkan pipelines.

* `present.vert` / `present.frag` – planned shader-based presenter (scaling
  filters, post-processing). The shipping presenter uses `vkCmdBlitImage`
  and therefore needs no compiled shaders.

Guest (Maxwell) shaders are translated at runtime by
`gpu/shader/shader_translator.*` – **not implemented yet**; see that header.
