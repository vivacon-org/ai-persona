import { AuthError } from "@/modules/shared/domain/valueobject/auth-error";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/modules/accounts/domain/valueobject/session-settings";

/** The most used passwords of 8 characters or more: the first ones anybody tries. */
const COMMON: ReadonlySet<string> = new Set(
  `12345678 123456789 1234567890 12345678910 0123456789 0987654321 987654321 87654321 11111111 111111111 1111111111
  00000000 000000000 88888888 99999999 66666666 12341234 11223344 1122334455 123123123 123321123 147258369 789456123
  password password1 password12 password123 password1234 password! passw0rd p@ssw0rd p@ssword pa55word mypassword
  qwertyui qwertyuiop qwerty123 qwerty12 qwerty1234 1qaz2wsx 1q2w3e4r 1q2w3e4r5t q1w2e3r4 q1w2e3r4t5 qazwsxedc
  asdfghjk asdfghjkl zxcvbnm1 zxcvbnm123 abcdefgh abcd1234 abc12345 abc123456 a1b2c3d4 a1234567 a12345678 aa123456
  iloveyou iloveyou1 sunshine princess football baseball basketball superman batman123 starwars trustno1 whatever
  welcome1 welcome123 letmein1 letmein123 admin123 admin1234 administrator changeme changeme123 computer internet
  michelle jennifer jordan23 charlie1 monkey123 dragon123 master123 shadow123 test1234 testtest secret123 matkhau123
  matkhau1 anhyeuem anhyeuem123 emyeuanh 123456789a 123456aA@ aipersona ai-persona aipersona123`
    .toLowerCase()
    .split(/\s+/),
);

/** Length over symbols (NIST SP 800-63B): long enough, not a common password, not the email itself. */
export function checkPassword(password: string, email: string): void {
  if (password.length < PASSWORD_MIN) throw new AuthError(`Use at least ${PASSWORD_MIN} characters`, 400);
  if (password.length > PASSWORD_MAX) throw new AuthError(`Use at most ${PASSWORD_MAX} characters`, 400);
  const plain: string = password.trim().toLowerCase();
  if (COMMON.has(plain) || new Set(plain).size < 3 || plain === email || plain === email.split("@")[0])
    throw new AuthError("This password is too easy to guess. Choose another one.", 400);
}
