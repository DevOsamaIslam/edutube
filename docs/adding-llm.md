# Implementation directive

Integrate an entirely local LLM into the existing Chrome extension.

Do not rebuild the extension, replace its existing UI framework, or disrupt existing functionality.

Use WebLLM and WebGPU for local inference. The user must be able to install the extension, open its AI interface, download a compatible model, and start using it without installing Docker, Ollama, Python, Node.js, or any separate application.

Before making changes:

1. Inspect the existing repository, manifest, build system, background scripts, messaging architecture, and UI.
2. Identify the best integration points.
3. Verify the currently supported WebLLM models and Chrome compatibility.
4. Produce a short implementation plan.

Then implement:

- Model compatibility detection.
- Model selection and download UI.
- Download progress and error handling.
- Persistent model caching.
- Dedicated inference worker.
- Streaming text generation.
- AI messaging service.
- Model lifecycle management.
- Integration with existing webpage context extraction, if available.
- Model deletion and re-download functionality.

Important architectural requirements:

- Do not put inference inside the popup.
- Do not rely on an extension service worker remaining permanently alive.
- Use one inference engine instance per extension profile.
- Do not download model weights again if valid cached artifacts already exist.
- Do not execute remotely hosted JavaScript.
- Do not send user prompts or webpage content to external AI services.
- Treat webpage content as untrusted input.
- Keep existing extension functionality unchanged.

Use a model that is officially supported by the selected WebLLM version. Do not assume that any arbitrary Hugging Face model is compatible.

Build and test the production extension. Verify actual model downloading, initialization, inference, streaming, caching, browser restart recovery, and error handling.

Do not stop after creating a prototype or displaying a mock download interface. Deliver a working implementation.

At completion, provide:

1. Files created and modified.
2. Architecture implemented.
3. Model selected and actual download size.
4. Installation and testing instructions.
5. Known limitations.
6. Test results.
