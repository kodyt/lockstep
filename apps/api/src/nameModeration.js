// Pure, shared by server-side enforcement and mobile form validation. This
// conservative MVP filter catches whole abusive words and common obfuscation,
// not arbitrary substrings of real names. It is not a comprehensive classifier.
const prohibited = new Set([
  'fuck','fucker','fucking','fck','fcking','motherfucker','shit','shitty','bullshit',
  'bitch','bitches','cunt','asshole','dickhead','whore','slut','porn','pornography',
  'nigger','nigga','faggot','kike','chink','spic','retard','retarded','rape','rapist',
  'killyourself','killurself','godie','nazi','nazis'
])
const leet = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's' }
const normalize = value => value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
  .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
  .replace(/[0134578@$]/g, char => leet[char])

export function isObjectionableName(value) {
  if (typeof value !== 'string') return false
  const words = normalize(value).match(/[\p{L}\p{N}]+/gu) || []
  if (words.some(word => prohibited.has(word))) return true
  // Catch punctuation/space-separated evasions and a small set of explicit
  // phrases. Do not reject innocent substrings (e.g. "Scunthorpe").
  for (let i = 0; i < words.length; i++) {
    let combined = words[i]
    let shortPart = words[i].length <= 2
    for (let j = i + 1; j < Math.min(i + 6, words.length); j++) {
      combined += words[j]
      shortPart ||= words[j].length <= 2
      if ((shortPart || combined === 'killyourself' || combined === 'killurself') && prohibited.has(combined)) return true
    }
  }
  return false
}

export function nameValidation(value, kind = 'display') {
  const label = kind === 'group' ? 'group name' : 'display name'
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 50 ||
      /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/.test(value) || value.includes('@')) {
    return 'Enter a ' + label + ' of 1–50 characters, not an email address.'
  }
  if (isObjectionableName(value)) return 'Choose a respectful ' + label + ' that follows the community guidelines.'
  return null
}
export const publicGroupName = value => nameValidation(value, 'group') ? 'Private group' : value.trim()
