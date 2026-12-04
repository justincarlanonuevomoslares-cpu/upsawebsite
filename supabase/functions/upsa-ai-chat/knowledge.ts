export const routes = {
  home: '/',
  about: '/about/about.html',
  rankings: '/rankings/rankings.html',
  athletes: '/athletes.html',
  events: '/events.html',
  news: '/news.html',
  membership: '/membership/membership.html',
  contact: '/contact.html'
} as const;

export const pageContextByPath = new Map<string, string>([
  ['/', 'The visitor is on the UPSA homepage.'],
  ['/index.html', 'The visitor is on the UPSA homepage.'],
  [routes.about, 'The visitor is reading about UPSA.'],
  [routes.rankings, 'The visitor is exploring athlete rankings.'],
  [routes.athletes, 'The visitor is browsing the athlete directory.'],
  [routes.events, 'The visitor is exploring events.'],
  [routes.news, 'The visitor is reading UPSA news.'],
  [routes.membership, 'The visitor is exploring membership.'],
  [routes.contact, 'The visitor is looking for support or contact details.']
]);

export const officialInformation = {
  about: {
    answer: 'UPSA is the United Philippine Surfing Association. The website describes its work as developing athletes, organizing events, and building the surfing community across the Philippines. Its homepage says it has supported Philippine surfing since 2007.',
    source: { title: 'About UPSA', href: routes.about }
  },
  membership: {
    answer: 'A current UPSA membership is required for athletes entering UPSA-sanctioned Pilipinas Surfing National Tour events. The website lists Annual Membership at PHP 1,000 per season and One-Time Membership at PHP 500 for one event. An account alone does not register or pay for membership. Plans and eligibility remain subject to the current UPSA Rulebook and registration instructions.',
    source: { title: 'Membership and plans', href: routes.membership }
  },
  contact: {
    answer: 'The official Contact page lists hello@upsa.ph and +63 918 277 0818. Its contact form opens the visitor’s email app; do not send passwords or payment credentials.',
    sources: [
      { title: 'Contact UPSA', href: routes.contact },
      { title: 'Email UPSA', href: 'mailto:hello@upsa.ph' },
      { title: 'Call UPSA', href: 'tel:+639182770818' }
    ]
  }
};

export const sourceForRoute = (title: string, href: string) => ({ title, href });
