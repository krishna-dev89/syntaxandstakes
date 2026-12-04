import { useState } from 'react';
import type { CSSProperties } from 'react';
import { OwlPortrait } from '../commentator';
import { average, feedbackMood, reviewDate, reviews } from './reviews';
import './feedback.css';

function Stars({ rating }: { rating: number }) {
  return <span className="feedback-stars" role="img" aria-label={`${rating} out of 5 stars`}
    style={{ '--rating-fill': `${rating / 5 * 100}%` } as CSSProperties}>
    <span aria-hidden="true">☆☆☆☆☆</span>
    <span className="feedback-stars-fill" aria-hidden="true">★★★★★</span>
  </span>;
}

function ReviewPhoto({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  return failed
    ? <span className="feedback-photo feedback-photo-fallback" aria-hidden="true">♠</span>
    : <img className="feedback-photo" src={url} alt="" width={52} height={52} loading="lazy"
      referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

export function Feedback() {
  const mood = feedbackMood(average);

  return <section className="feedback-page" aria-labelledby="feedback-title">
    <header className="feedback-intro">
      <div>
        <p className="eyebrow">Player reviews</p>
        <h1 id="feedback-title">Feedback</h1>
      </div>
      <div className="feedback-summary panel">
        <div className="feedback-average">
          <strong>{average.toFixed(1)}<span> / 5</span></strong>
          <Stars rating={average} />
          <small>{reviews.length} reviews</small>
        </div>
        <div className="commentator-plaque feedback-owlet" data-mood={mood}>
          <OwlPortrait pose={mood} label={`Hootsworth looks ${mood}`} />
          <div className="mascot-label"><strong>Hootsworth</strong><span>{mood}</span></div>
        </div>
      </div>
    </header>
    <ul className="feedback-grid">
      {reviews.map(review => {
        const date = new Date(review.timestamp * 1000);
        return <li className="panel feedback-card" key={review.timestamp}>
          <div className="feedback-meta">
            <ReviewPhoto url={review.photo} />
            <div>
              <Stars rating={review.rating} />
              <time dateTime={date.toISOString()}>{reviewDate(date)}</time>
            </div>
          </div>
          <blockquote>{review.comment}</blockquote>
          <p className="feedback-reaction"><span>Hootsworth</span>{review.reaction}</p>
        </li>;
      })}
    </ul>
  </section>;
}
