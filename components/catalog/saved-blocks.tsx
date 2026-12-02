"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { BookmarkPlus, Check, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { SiteSection } from "@/lib/store-site";

// The workspace's library of saved homepage blocks in the studio: save any block with its words, photos
// and style, then add it to this or any other storefront (app/api/admin/site/sections).

type Saved = { id: string; name: string; section: SiteSection; createdAt: string };
type Library = {
  blocks: Saved[] | null;
  error: string;
  save: (name: string, section: SiteSection) => Promise<void>;
  remove: (id: string) => Promise<void>;
};
const LibraryContext = createContext<Library | null>(null);

async function request<T>(init?: RequestInit, query = ""): Promise<T> {
  const response = await fetch(`/api/admin/site/sections${query}`, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.error || "Please try again.");
  return data as T;
}

export function SavedBlocksProvider({ children }: { children: React.ReactNode }) {
  const [blocks, setBlocks] = useState<Saved[] | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    request<{ sections: Saved[] }>()
      .then((data) => live && setBlocks(data.sections))
      .catch((cause: Error) => live && setError(cause.message));
    return () => {
      live = false;
    };
  }, []);
  const save = useCallback(async (name: string, section: SiteSection) => {
    const { saved } = await request<{ saved: Saved }>({ method: "POST", body: JSON.stringify({ name, section }) });
    setBlocks((current) => [saved, ...(current ?? [])]);
  }, []);
  const remove = useCallback(async (id: string) => {
    await request({ method: "DELETE" }, `?id=${encodeURIComponent(id)}`);
    setBlocks((current) => (current ?? []).filter((block) => block.id !== id));
  }, []);
  return <LibraryContext.Provider value={{ blocks, error, save, remove }}>{children}</LibraryContext.Provider>;
}

const useLibrary = () => {
  const library = useContext(LibraryContext);
  if (!library) throw Error("Saved blocks need a SavedBlocksProvider.");
  return library;
};

/** "Save for reuse" under an open block: names the block and adds it to the library. */
export function SaveBlockButton({ section, defaultName }: { section: SiteSection; defaultName: string }) {
  const { save } = useLibrary();
  const [open, setOpen] = useState(false),
    [name, setName] = useState(""),
    [state, setState] = useState<"idle" | "saving" | "saved">("idle"),
    [error, setError] = useState("");
  if (!open)
    return (
      <Button
        type="button"
        variant="outline"
        className="saved-block-start"
        onClick={() => {
          setName((section.title || defaultName).slice(0, 60));
          setState("idle");
          setError("");
          setOpen(true);
        }}
      >
        {state === "saved" ? <Check size={15} /> : <BookmarkPlus size={15} />}
        {state === "saved" ? "Saved to your blocks" : "Save for reuse"}
      </Button>
    );
  return (
    <form
      className="saved-block-form"
      onSubmit={async (event) => {
        event.preventDefault();
        setState("saving");
        setError("");
        try {
          await save(name, section);
          setState("saved");
          setOpen(false);
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : "Please try again.");
          setState("idle");
        }
      }}
    >
      <label>
        Name this block
        <Input autoFocus maxLength={60} required value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <p className="builder-hint">Saved blocks keep their words, photos, video and style, and you can add them to any of your storefronts.</p>
      <div>
        <Button type="submit" disabled={state === "saving" || !name.trim()}>
          {state === "saving" ? "Saving…" : "Save block"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
      {error && <p role="alert" className="builder-warn">{error}</p>}
    </form>
  );
}

/** The saved blocks, ready to add to this storefront. */
export function SavedBlockLibrary({
  names,
  canAdd,
  onAdd,
}: {
  names: Record<SiteSection["type"], string>;
  canAdd: boolean;
  onAdd: (section: SiteSection) => void;
}) {
  const { blocks, error, remove } = useLibrary();
  const [removing, setRemoving] = useState<Saved | null>(null),
    [removeError, setRemoveError] = useState("");
  return (
    <div className="saved-blocks">
      <h3>Your saved blocks</h3>
      {error ? (
        <p className="builder-warn">{error}</p>
      ) : blocks === null ? (
        <p className="builder-hint">Loading your saved blocks…</p>
      ) : !blocks.length ? (
        <p className="builder-hint">
          Open any block and choose <strong>Save for reuse</strong> to keep it here, ready for this and your other storefronts.
        </p>
      ) : (
        <ul>
          {blocks.map((block) => (
            <li key={block.id}>
              <span>
                <strong>{block.name}</strong>
                <small>{names[block.section.type]}</small>
              </span>
              <Button type="button" variant="outline" size="sm" disabled={!canAdd} onClick={() => onAdd(block.section)}>
                <Plus size={14} />
                Add
              </Button>
              <Button type="button" variant="ghost" size="icon" aria-label={`Delete the saved block ${block.name}`} onClick={() => setRemoving(block)}>
                <Trash2 size={14} />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {removeError && <p role="alert" className="builder-warn">{removeError}</p>}
      <AlertDialog open={!!removing} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{removing?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              It leaves your saved blocks. Storefronts you already added it to keep their copy.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (!removing) return;
                setRemoveError("");
                try {
                  await remove(removing.id);
                } catch (cause) {
                  setRemoveError(cause instanceof Error ? cause.message : "Please try again.");
                }
                setRemoving(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
