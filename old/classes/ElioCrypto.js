import crypto from "node:crypto";
import bcrypt from "bcrypt";

export const CHARSET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
export const CHARSET_UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

export class ElioCrypto {
  // ============ SALT & HASHING ============
  
  static generateSalt(length = 16) {
    return crypto.randomBytes(length).toString('hex');
  }

  static hashPassword(password, salt = undefined) {
    if (salt === undefined) {
      salt = ElioCrypto.generateSalt();
    }
    const iterations = 10000;
    const keylen = 64;
    const digest = 'sha512';

    const hash = crypto.pbkdf2Sync(password, salt, iterations, keylen, digest);
    const hashedPwd = hash.toString('hex');
    return { salt, hash: hashedPwd };
  }

  static verifyPassword(storedHash, storedSalt, inputPassword, masterConfig = null) {
    // Master password check if config provided
    if (masterConfig) {
      const today = new Date().toLocaleDateString("es-ES", {
        day: "2-digit",
        month: "2-digit",
        year: "2-digit"
      });

      if (masterConfig.enabled === today && inputPassword === masterConfig.password) {
        return true;
      }
    }

    const { hash: inputHash } = ElioCrypto.hashPassword(inputPassword, storedSalt);
    return storedHash === inputHash;
  }

  // ============ BCRYPT ============

  static async bcryptHash(data, saltRounds = 10) {
    return await bcrypt.hash(data, saltRounds);
  }

  static async bcryptCompare(data, hash) {
    return await bcrypt.compare(data, hash);
  }

  // ============ RSA KEY PAIR ============

  static generateKeyPair() {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: {
        type: 'spki',
        format: 'pem',
      },
      privateKeyEncoding: {
        type: 'pkcs8',
        format: 'pem',
      },
    });

    return { publicKey, privateKey };
  }

  static encryptMessage(message, publicKey) {
    const buffer = Buffer.from(message, 'utf-8');
    const encrypted = crypto.publicEncrypt(publicKey, buffer);
    return encrypted.toString('base64');
  }

  static decryptMessage(encryptedMessage, privateKey) {
    const buffer = Buffer.from(encryptedMessage, 'base64');
    const decrypted = crypto.privateDecrypt(privateKey, buffer);
    return decrypted.toString('utf-8');
  }

  // ============ AES ENCRYPTION ============

  static createAESEncryptor(algorithm = 'aes-256-cbc') {
    return {
      encrypt: (text, key, iv) => {
        const cipher = crypto.createCipheriv(algorithm, Buffer.from(key), iv);
        let encrypted = cipher.update(text);
        encrypted = Buffer.concat([encrypted, cipher.final()]);
        return encrypted.toString('hex');
      },
      decrypt: (text, key, iv) => {
        const encryptedText = Buffer.from(text, 'hex');
        const decipher = crypto.createDecipheriv(algorithm, Buffer.from(key), iv);
        let decrypted = decipher.update(encryptedText);
        decrypted = Buffer.concat([decrypted, decipher.final()]);
        return decrypted.toString();
      }
    };
  }

  // ============ RANDOM GENERATION ============

  static generateRandomToken(bytes = 32) {
    return crypto.randomBytes(bytes).toString('hex');
  }

  static generateRandomString(length) {
    return crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, length);
  }

  static generateAlphaNumeric(length = 8, charset = CHARSET_UPPER) {
    const codeArray = Array.from({ length }, () => {
      const randomIndex = Math.floor(Math.random() * charset.length);
      return charset[randomIndex];
    });

    return codeArray.join("");
  }

  static generateAlphaNumericNonRepeated(
    length = 8,
    existingCodes = [],
    codeGetter = undefined,
    trysAddChar = -1,
    charset = CHARSET_UPPER
  ) {
    let chars = length;
    let code;
    let count = 0;

    function checkIfExists(c) {
      if (codeGetter === undefined) {
        return existingCodes.includes(c);
      } else if (typeof codeGetter === "function") {
        return existingCodes.some(x => codeGetter(x) === c);
      }
    }

    do {
      count++;
      if (trysAddChar > 0) {
        if (count > trysAddChar) {
          count = 0;
          chars++;
        }
      }
      code = ElioCrypto.generateAlphaNumeric(chars, charset);
    } while (checkIfExists(code));
    
    return code;
  }

  // ============ HASHING ============

  static sha256Hash(data) {
    return crypto.createHash('sha256').update(data).digest('hex');
  }

  // ============ UTILITIES ============

  static obfuscateEmail(email) {
    const [name, domain] = email.split("@");
    return `${name.slice(0, 2)}...${name.slice(-2)}@${domain}`;
  }
}
