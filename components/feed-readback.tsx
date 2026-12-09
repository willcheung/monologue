import type { ReactNode } from "react";

export function FeedReadback({
  id = "feed-readback",
  lead,
  question,
  answer,
  note,
}: {
  id?: string;
  lead: string;
  question: string;
  answer: string;
  note?: ReactNode;
}) {
  return (
    <section className="feed-readback" aria-labelledby={id}>
      <h2 id={id} className="feed-readback-lead">{lead}</h2>
      <div className="feed-readback-exchange">
        <p className="feed-readback-question"><span className="feed-readback-who">You</span> {question}</p>
        <p className="feed-readback-answer"><span className="feed-readback-who">Agent</span> {answer}</p>
      </div>
      {note ? <p className="feed-readback-note">{note}</p> : null}
    </section>
  );
}
