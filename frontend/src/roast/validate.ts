export type RoastFields = {
  nickname: string;
  email: string;
  guests: string;
};

type FormError = { field: keyof RoastFields; message: string };

export function firstRoast(values: RoastFields): FormError | undefined {
  const nickname = values.nickname.trim();
  const email = values.email.trim();
  const guests = values.guests.trim();

  if (!nickname) {
    return { field: 'nickname', message: 'The nickname box is doing an excellent impression of thin air. Enter a nickname.' };
  }
  if (nickname.length < 3 || nickname.length > 18) {
    return { field: 'nickname', message: 'That nickname missed the dress code. Give it 3 to 18 characters.' };
  }
  if (!email) {
    return { field: 'email', message: 'That email box is quieter than a folded hand. Enter an email address.' };
  }
  if (!/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)) {
    return { field: 'email', message: 'That address would send the invitation on a scavenger hunt. Use a format like name@example.com.' };
  }
  if (!guests) {
    return { field: 'guests', message: 'The guest count pulled a disappearing act. Enter how many seats you need.' };
  }
  if (!/^[+-]?\d+$/.test(guests)) {
    return { field: 'guests', message: 'The seating chart refuses to do math tricks. Enter a whole number, like 2.' };
  }
  if (Number(guests) < 1 || Number(guests) > 6) {
    return { field: 'guests', message: 'That guest count wandered off the seating chart. Pick a number from 1 to 6.' };
  }
}
