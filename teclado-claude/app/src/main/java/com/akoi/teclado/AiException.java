package com.akoi.teclado;

/** Error with a message ready to show to the person in the keyboard. */
final class AiException extends Exception {
    AiException(String msg) { super(msg); }
}
