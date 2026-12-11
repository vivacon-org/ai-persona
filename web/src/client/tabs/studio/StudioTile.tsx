import { type CandidateView } from "../../api";
import { IgImage } from "../../components";
import { type Stage } from "../../stage";
import { NEXT_ACTION } from "./Steps";
import { Steps } from "./Steps";

export function StudioTile({ c, stage, onOpen, onDiscard }: {
  c: CandidateView; stage: Stage; onOpen: () => void; onDiscard: () => void;
}) {
  const pending = c.results.filter((r) => r.status === "pending").length;
  const good = c.results.filter((r) => r.status === "good").length;
  return (
    <article className="card studio-tile">
      <button type="button" className="img-button" onClick={onOpen} aria-label="Open this post idea">
        <IgImage className="tile-img" item={c.media[c.mediaIndex]} title="Reference" />
      </button>
      <div className="card-body">
        <Steps stage={stage} short />
        <div className="small muted">
          {c.post?.username ? "@" + c.post.username : "Post idea"}
          {c.media.length > 1 ? ` · ${c.media.length} images` : ""}
          {c.results.length ? ` · ${c.results.length} Flow (${good} good)` : ""}
        </div>
        <div className="row">
          <button className={stage === "posted" ? "" : "primary"} onClick={onOpen}>
            {NEXT_ACTION[stage]}{stage === "review" && pending ? ` ${pending}` : ""}
          </button>
          <div className="grow" />
          <button type="button" className="danger quiet" disabled={stage === "posted"}
            title={stage === "posted" ? "In a post — discard the post in Posts first" : "Discard and return to Trends"}
            onClick={onDiscard}>Discard</button>
        </div>
      </div>
    </article>
  );
}
