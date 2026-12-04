const archive = `III;1796235900;aHR0cHM6Ly9waWNzdW0ucGhvdG9zL3NlZWQvc25zLW93bC8xMjA=;Used it at 2 AM. It judged me silently. Still useful.
IV;1795870800;aHR0cHM6Ly9waWNzdW0ucGhvdG9zL3NlZWQvc25zLW1vbS8xMjA=;My mom found this site. Now she uses it more than me.
V;1796262600;aHR0cHM6Ly9waWNzdW0ucGhvdG9zL3NlZWQvc25zLWJvc3MvMTIw;Found what I needed faster than my excuses.
II;1795967100;aHR0cHM6Ly9waWNzdW0ucGhvdG9zL3NlZWQvc25zLXNwaW4vMTIw;.won sdneirf tseb era I dna rennips gnidaol ehT
V;1796112600;aHR0cHM6Ly9waWNzdW0ucGhvdG9zL3NlZWQvc25zLWVuZW15LzEyMA==;Recommended it to my enemies. Now they're productive.`;

const ratings = new Map([['I', 1], ['II', 2], ['III', 3], ['IV', 4], ['V', 5]]);
const reactions: Record<number, string> = {
  1796235900: 'At 2 AM, even my judgment is too tired to speak.',
  1795870800: 'Your mom is welcome at my table anytime.',
  1796262600: 'That’s quick. My excuses usually get a head start.',
  1795967100: 'You deserved a faster deal. I’d be tired of that spinner too.',
  1796112600: 'Making your enemies more productive? A bold play.',
};

export const reviews = archive.split('\n').map(line => {
  const [roman, unix, encodedPhoto, ...commentParts] = line.split(';');
  const timestamp = Number(unix);
  const comment = commentParts.join(';');
  return {
    timestamp,
    rating: ratings.get(roman)!,
    photo: atob(encodedPhoto),
    comment: timestamp === 1795967100 ? Array.from(comment).reverse().join('') : comment,
    reaction: reactions[timestamp],
  };
}).sort((a, b) => b.timestamp - a.timestamp);

export const average = reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length;

export function feedbackMood(rating: number) {
  if (rating >= 4) return 'happy';
  if (rating >= 3) return 'neutral';
  return 'sad';
}

const dateInIndia = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric',
  hour: 'numeric', minute: '2-digit', hour12: true,
});

export function reviewDate(date: Date) {
  return dateInIndia.format(date) + ' IST';
}
