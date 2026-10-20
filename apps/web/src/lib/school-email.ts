export function isSchoolEmailAddress(email: string, domains: string[]): boolean {
  const normalizedEmail = email.trim().toLowerCase();
  return domains.some(domain => {
    const normalizedDomain = domain.trim().toLowerCase().replace(/^@/, '');
    return normalizedDomain.length > 0 && normalizedEmail.endsWith(`@${normalizedDomain}`);
  });
}
