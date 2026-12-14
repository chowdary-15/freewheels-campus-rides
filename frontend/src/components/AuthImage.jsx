import React, { useEffect, useRef, useState } from 'react';
import { fetchAuthImage } from '../services/api.js';

// Renders an image that lives behind authentication (e.g. KYC documents).
// The file is fetched with the user's token and shown from a temporary object URL,
// so no public or guessable image URL ever exists.
export default function AuthImage({ path, openOnClick = false, onError, alt = '', style, ...rest }) {
  const [src, setSrc] = useState(null);
  const [failed, setFailed] = useState(false);
  const failRef = useRef(null);

  useEffect(() => {
    if (!path) return undefined;
    let url = null;
    let cancelled = false;
    setSrc(null);
    setFailed(false);
    fetchAuthImage(path)
      .then((u) => { url = u; if (cancelled) URL.revokeObjectURL(u); else setSrc(u); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [path]);

  // When the document cannot be loaded, fire a real 'error' event on a hidden <img> so the caller's
  // existing onError fallback (e.g. "document not available") runs exactly as it would for a broken image.
  useEffect(() => {
    if (failed && failRef.current) failRef.current.dispatchEvent(new Event('error'));
  }, [failed]);

  if (failed) {
    return <img ref={failRef} alt={alt} style={{ display: 'none' }} onError={onError} {...rest} />;
  }
  if (!src) return <div className="kyc-doc-img" style={{ ...style, opacity: 0.4, minHeight: 80 }} aria-busy="true" />;

  return (
    <img
      {...rest}
      alt={alt}
      src={src}
      onError={onError}
      onClick={openOnClick ? () => window.open(src, '_blank', 'noopener') : rest.onClick}
      style={{ ...(openOnClick ? { cursor: 'pointer' } : {}), ...style }}
    />
  );
}
