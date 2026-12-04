import { useState } from 'react';
import type { FormEvent } from 'react';
import { OwlPortrait } from '../commentator';
import { firstRoast } from './validate';
import type { RoastFields } from './validate';
import './roast.css';

const fields = [
  { name: 'nickname', label: 'Nickname', type: 'text', autoComplete: 'nickname', hint: '3–18 characters' },
  { name: 'email', label: 'Email', type: 'email', autoComplete: 'email', hint: 'name@example.com' },
  { name: 'guests', label: 'Guest count', type: 'text', inputMode: 'numeric', hint: '1–6 guests' },
] as const;

export function RoastForm() {
  const [values, setValues] = useState<RoastFields>({ nickname: '', email: '', guests: '' });
  const [attempted, setAttempted] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const error = attempted ? firstRoast(values) : undefined;
  const mood = error ? 'smug' : 'happy';
  const message = error?.message ?? (submitted
    ? 'Nicely done! Every detail is clear and your form passed all my checks.'
    : 'Give me a nickname, an email, and a guest count. I’ll check the details.');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const failed = firstRoast(values);
    setAttempted(true);
    setSubmitted(!failed);
    if (failed) {
      const input = event.currentTarget.elements.namedItem(failed.field);
      if (input instanceof HTMLInputElement) input.focus();
    }
  }

  return <section className="roast-page" aria-labelledby="roast-title">
    <header className="roast-heading">
      <h1 id="roast-title">Roast My <em>Form</em></h1>
      <p>Try a practice table reservation. Hootsworth will check your entry.</p>
    </header>
    <aside className="roast-owl" aria-label="Hootsworth’s feedback">
      <div className="commentator-plaque" data-mood={mood}>
        <OwlPortrait pose={mood} />
        <div className="mascot-label"><strong>Hootsworth</strong><span>{mood}</span></div>
      </div>
      <p id="roast-message" className="commentator-bubble is-speaking" role="status" aria-atomic="true">{message}</p>
    </aside>
    <form className="panel roast-form" noValidate onSubmit={submit}>
      {fields.map(({ name, label, hint, ...inputProps }) => {
        const invalid = error?.field === name;
        const id = `roast-${name}`;
        return <div className="roast-field" key={name}>
          <label htmlFor={id}>{label}</label>
          <input {...inputProps} id={id} name={name} value={values[name]} required
            aria-invalid={invalid || undefined} aria-describedby={invalid ? 'roast-message' : `${id}-hint`}
            onChange={event => {
              setValues({ ...values, [name]: event.target.value });
              setSubmitted(false);
            }} />
          <small id={`${id}-hint`}>{hint}</small>
        </div>;
      })}
      <button type="submit" className="primary">Check my form</button>
    </form>
  </section>;
}
