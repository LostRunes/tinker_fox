import logo from '../assets/logo-128.png';

/** The Tinker Fox logo (the fox at its breadboard), as shown in the toolbar. */
export function FoxLogo({ size = 22 }: { size?: number }) {
  return <img src={logo} width={size} height={size} alt="" aria-hidden style={{ display: 'block', borderRadius: size * 0.2 }} />;
}
