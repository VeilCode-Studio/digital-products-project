import Image from "next/image";
import { Terminal } from "lucide-react";

/** Decorative overview of the assistants already supported by the connection tabs. */
export function AssistantCluster() {
  return <div className="conn-assistants" aria-hidden="true">
    <div className="conn-assistant-art">
      <span className="conn-assistant-orbit" /><span className="conn-assistant-orbit conn-assistant-orbit-back" />
      <div className="conn-assistant-float conn-assistant-tile conn-assistant-claude">
        <Image src="/brand/assistants/claude.svg" alt="" width={42} height={42} unoptimized draggable={false} />
        <span>Claude</span>
      </div>
      <div className="conn-assistant-float conn-assistant-tile conn-assistant-chatgpt">
        <Image src="/brand/assistants/openai.svg" alt="" width={48} height={48} unoptimized draggable={false} />
        <span>ChatGPT</span>
      </div>
      <div className="conn-assistant-float conn-assistant-tile conn-assistant-gemini">
        <Image src="/brand/assistants/gemini.png" alt="" width={40} height={40} unoptimized draggable={false} />
        <span>Gemini</span>
      </div>
      <span className="conn-assistant-float conn-assistant-chip conn-assistant-code"><Terminal size={14} />Claude Code</span>
      <span className="conn-assistant-float conn-assistant-chip conn-assistant-codex"><Terminal size={14} />Codex</span>
      <span className="conn-assistant-float conn-assistant-chip conn-assistant-cli"><Image src="/brand/assistants/gemini-cli.svg" alt="" width={16} height={16} unoptimized draggable={false} />Gemini CLI</span>
    </div>
  </div>;
}
