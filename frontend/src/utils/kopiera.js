// navigator.clipboard finns bara på https, och sajten körs på http hemma.
export function kopiera(text) {
  const f = document.createElement('textarea');
  f.value = text;
  f.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.append(f);
  f.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    // får inte kopiera: då får man markera texten själv
  }
  f.remove();
  return ok;
}
