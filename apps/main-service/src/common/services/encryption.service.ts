import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';

export interface DecryptedCardData {
  cardNumber: string;
  securityCode: string;
  expiryDate: string;
}

@Injectable()
export class EncryptionService {
  private readonly logger = new Logger(EncryptionService.name);
  private readonly algorithm = 'aes-256-cbc';
  private readonly encryptionKey: string;

  constructor(private configService: ConfigService) {
    this.encryptionKey = this.configService.get<string>('ENCRYPTION_KEY') || '';
    
    if (!this.encryptionKey) {
      throw new Error('ENCRYPTION_KEY must be defined in environment variables');
    }
  }

  /**
   * Desencripta datos de tarjeta encriptados desde el frontend
   */
  decryptCardData(encryptedData: string): string {
    if (!encryptedData) {
      return '';
    }

    try {
      const parts = encryptedData.split(':');
      if (parts.length !== 2) {
        throw new Error('Invalid encrypted data format');
      }

      const iv = Buffer.from(parts[0], 'hex');
      const encryptedText = parts[1];

      // Verificar si es formato crypto-js con "Salted"
      if (encryptedText.startsWith('U2FsdGVkX1')) {
        return this.decryptCryptoJSFormat(encryptedText);
      }

      // Formato estándar AES-256-CBC
      const decipher = crypto.createDecipheriv(this.algorithm, Buffer.from(this.encryptionKey), iv);
      
      let decrypted = decipher.update(encryptedText, 'base64', 'utf8');
      decrypted += decipher.final('utf8');

      return decrypted;
    } catch (error) {
      this.logger.error('Error decrypting card data', error.stack);
      throw new Error('Decryption failed');
    }
  }

  /**
   * Desencripta formato crypto-js (compatible con frontend React Native)
   */
  private decryptCryptoJSFormat(encryptedText: string): string {
    try {
      // Decodificar base64
      const encryptedBytes = Buffer.from(encryptedText, 'base64');
      
      // Verificar "Salted__" header (8 bytes)
      const saltedHeader = encryptedBytes.slice(0, 8);
      if (saltedHeader.toString() !== 'Salted__') {
        throw new Error('Invalid crypto-js format');
      }

      // Extraer salt (8 bytes después del header)
      const salt = encryptedBytes.slice(8, 16);
      
      // Extraer datos encriptados
      const encrypted = encryptedBytes.slice(16);

      // Derivar key e IV usando EVP_BytesToKey (compatible con crypto-js)
      const keyIv = this.evpBytesToKey(this.encryptionKey, salt, 32, 16);
      
      // Desencriptar
      const decipher = crypto.createDecipheriv(this.algorithm, keyIv.key, keyIv.iv);
      decipher.setAutoPadding(true);
      
      let decrypted = decipher.update(encrypted, undefined, 'utf8');
      decrypted += decipher.final('utf8');

      return decrypted;
    } catch (error) {
      this.logger.error('Error decrypting crypto-js format', error.stack);
      throw new Error('Crypto-js decryption failed');
    }
  }

  /**
   * Implementación de EVP_BytesToKey para compatibilidad con crypto-js
   */
  private evpBytesToKey(password: string, salt: Buffer, keyLen: number, ivLen: number): { key: Buffer, iv: Buffer } {
    const d: Buffer[] = [];
    let f: Buffer | null = null;
    
    while (d.reduce((acc, buf) => acc + buf.length, 0) < keyLen + ivLen) {
      const hash = crypto.createHash('md5');
      if (f) {
        hash.update(f);
      }
      hash.update(password, 'utf8');
      hash.update(salt);
      f = hash.digest();
      d.push(f);
    }
    
    const ms = Buffer.concat(d);
    return {
      key: ms.slice(0, keyLen),
      iv: ms.slice(keyLen, keyLen + ivLen)
    };
  }

  /**
   * Desencripta todos los datos de pago de forma segura
   */
  decryptPaymentData(encryptedPaymentData: any): DecryptedCardData {
    try {
      const cardNumber = this.decryptCardData(encryptedPaymentData.cardNumber);
      const securityCode = this.decryptCardData(encryptedPaymentData.securityCode);
      const expiryDate = this.decryptCardData(encryptedPaymentData.expiryDate);

      // Validar que los datos desencriptados son válidos
      this.validateDecryptedData({ cardNumber, securityCode, expiryDate });

      return { cardNumber, securityCode, expiryDate };
    } catch (error) {
      this.logger.error('Error decrypting payment data', error.stack);
      throw new Error('Payment data decryption failed');
    }
  }

  private validateDecryptedData(data: DecryptedCardData): void {
    if (!data.cardNumber || data.cardNumber.length < 13) {
      throw new Error('Invalid card number');
    }
    
    if (!data.securityCode || data.securityCode.length < 3) {
      throw new Error('Invalid security code');
    }
    
    if (!data.expiryDate) {
      throw new Error('Invalid expiry date');
    }
  }

  /**
   * Obtiene los últimos 4 dígitos de la tarjeta para almacenamiento seguro
   */
  getLastFourDigits(cardNumber: string): string {
    if (!cardNumber || cardNumber.length < 4) {
      return '****';
    }
    return cardNumber.slice(-4);
  }

  /**
   * Método para testing - encripta datos usando el mismo algoritmo
   */
  encryptForTesting(data: string): string {
    try {
      const iv = crypto.randomBytes(16);
      const cipher = crypto.createCipheriv(this.algorithm, Buffer.from(this.encryptionKey), iv);
      
      let encrypted = cipher.update(data, 'utf8', 'base64');
      encrypted += cipher.final('base64');
      
      return `${iv.toString('hex')}:${encrypted}`;
    } catch (error) {
      this.logger.error('Error encrypting test data', error.stack);
      throw new Error('Encryption failed');
    }
  }
}