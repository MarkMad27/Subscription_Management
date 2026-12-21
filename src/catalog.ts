import type { ItemInput } from '../shared/types'

/** Well-known services, to fill in the category and website. Prices differ by country and plan, so none are listed. */
export const CATALOG: [name: string, category: ItemInput['category'], site: string][] = [
  ['Netflix', 'Streaming', 'netflix.com'], ['Disney+', 'Streaming', 'disneyplus.com'], ['Hulu', 'Streaming', 'hulu.com'],
  ['HBO Max', 'Streaming', 'hbomax.com'], ['Prime Video', 'Streaming', 'primevideo.com'], ['Apple TV', 'Streaming', 'tv.apple.com'],
  ['Paramount+', 'Streaming', 'paramountplus.com'], ['Peacock', 'Streaming', 'peacocktv.com'], ['YouTube Premium', 'Streaming', 'youtube.com'],
  ['Crunchyroll', 'Streaming', 'crunchyroll.com'], ['Spotify', 'Music', 'spotify.com'], ['Apple Music', 'Music', 'music.apple.com'],
  ['Tidal', 'Music', 'tidal.com'], ['Deezer', 'Music', 'deezer.com'], ['Audible', 'News & reading', 'audible.com'],
  ['Kindle Unlimited', 'News & reading', 'amazon.com'], ['The New York Times', 'News & reading', 'nytimes.com'],
  ['The Economist', 'News & reading', 'economist.com'], ['Medium', 'News & reading', 'medium.com'],
  ['Microsoft 365', 'Software', 'microsoft.com'], ['Adobe Creative Cloud', 'Software', 'adobe.com'], ['Canva', 'Software', 'canva.com'],
  ['Notion', 'Software', 'notion.com'], ['Figma', 'Software', 'figma.com'], ['Claude', 'Software', 'claude.ai'], ['ChatGPT', 'Software', 'chatgpt.com'],
  ['GitHub', 'Software', 'github.com'], ['1Password', 'Software', '1password.com'], ['NordVPN', 'Software', 'nordvpn.com'],
  ['Grammarly', 'Software', 'grammarly.com'], ['iCloud+', 'Cloud storage', 'icloud.com'], ['Google One', 'Cloud storage', 'one.google.com'],
  ['Dropbox', 'Cloud storage', 'dropbox.com'], ['Xbox Game Pass', 'Gaming', 'xbox.com'], ['PlayStation Plus', 'Gaming', 'playstation.com'],
  ['Nintendo Switch Online', 'Gaming', 'nintendo.com'], ['Strava', 'Fitness', 'strava.com'], ['Peloton', 'Fitness', 'onepeloton.com'],
  ['Gym membership', 'Fitness', ''], ['Headspace', 'Fitness', 'headspace.com'], ['Amazon Prime', 'Shopping', 'amazon.com'], ['Costco', 'Shopping', 'costco.com'],
  ['HelloFresh', 'Food & delivery', 'hellofresh.com'], ['Uber One', 'Food & delivery', 'uber.com'], ['DoorDash DashPass', 'Food & delivery', 'doordash.com'],
  ['Mobile phone', 'Phone & internet', ''], ['Home internet', 'Phone & internet', ''], ['Electricity', 'Utilities', ''], ['Gas', 'Utilities', ''],
  ['Water', 'Utilities', ''], ['Rent', 'Housing', ''], ['Mortgage', 'Housing', ''], ['Property tax', 'Housing', ''], ['Home insurance', 'Insurance', ''],
  ['Car insurance', 'Insurance', ''], ['Health insurance', 'Insurance', ''], ['Life insurance', 'Insurance', ''], ['Car payment', 'Loans', ''],
  ['Student loan', 'Loans', ''], ['Transit pass', 'Transport', ''], ['Duolingo', 'Education', 'duolingo.com'], ['Coursera', 'Education', 'coursera.org'],
  ['Childcare', 'Childcare', ''], ['Domain name', 'Software', ''], ['Web hosting', 'Software', ''],
]
