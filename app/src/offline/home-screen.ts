export const HOME_SCREEN_KEY = 'repentitor.homeScreen';

type Nav = { userAgent: string; maxTouchPoints: number; standalone?: boolean };

export function needsHomeScreenCard(nav: Nav, standaloneDisplay: boolean): boolean {
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.userAgent.includes('Macintosh') && nav.maxTouchPoints > 1);
  return ios && nav.standalone !== true && !standaloneDisplay;
}
