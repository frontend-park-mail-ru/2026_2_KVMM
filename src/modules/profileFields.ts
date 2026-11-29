import {
  MAX_LENGTH,
  birthdayRange,
  validateBio,
  validateBirthday,
  validateEmail,
  validateName,
  validateNickname,
  validatePassword,
  validatePasswordConfirm,
  validatePhone,
} from "./validation";
import { attachPhoneMask } from "./phoneMask";
import type { InputConfig, InputOption } from "../components/Input/Input";

/**
 * Настройки поля профиля без имени: имя задаёт форма.
 */
export type FieldConfig = Omit<InputConfig, "name">;

const GENDERS: InputOption[] = [
  { value: "male", label: "Мужской" },
  { value: "female", label: "Женский" },
];

/**
 * Поля профиля и регистрации с правилами проверки. Обязательны только логин и пароли — как на бэке, остальные поля проверяются, только если заполнены. Повтор пароля читает пароль через valueOf.
 * @param valueOf Текущее значение другого поля по имени.
 * @returns Настройки полей по имени.
 */
export function fieldConfigs(
  valueOf: (name: string) => string,
): Record<string, FieldConfig> {
  return {
    nickname: {
      type: "text",
      placeholder: "Введите логин",
      autocomplete: "username",
      attributes: { maxlength: MAX_LENGTH.nickname },
      validate: validateNickname,
    },
    password: {
      type: "password",
      placeholder: "Введите пароль",
      autocomplete: "new-password",
      attributes: { maxlength: MAX_LENGTH.password },
      validate: validatePassword,
    },
    confirm_password: {
      type: "password",
      placeholder: "Повторите пароль",
      autocomplete: "new-password",
      attributes: { maxlength: MAX_LENGTH.password },
      validate: (value) => validatePasswordConfirm(value, valueOf("password")),
    },
    email: {
      type: "email",
      placeholder: "Введите email",
      autocomplete: "email",
      attributes: { maxlength: MAX_LENGTH.email },
      validate: validateEmail,
    },
    phone_number: {
      type: "tel",
      placeholder: "Введите номер телефона",
      autocomplete: "tel",
      mask: attachPhoneMask,
      validate: validatePhone,
    },
    profile_name: {
      type: "text",
      placeholder: "Введите имя",
      autocomplete: "given-name",
      attributes: { maxlength: MAX_LENGTH.name },
      validate: (value) => validateName(value, "profile_name"),
    },
    surname: {
      type: "text",
      placeholder: "Введите фамилию",
      autocomplete: "family-name",
      attributes: { maxlength: MAX_LENGTH.name },
      validate: (value) => validateName(value, "surname"),
    },
    patronymic: {
      type: "text",
      placeholder: "Введите отчество",
      autocomplete: "additional-name",
      attributes: { maxlength: MAX_LENGTH.name },
      validate: (value) => validateName(value, "patronymic"),
    },
    gender: {
      placeholder: "Выберите пол",
      autocomplete: "sex",
      options: GENDERS,
      validate: () => "",
    },
    birthday: {
      type: "date",
      placeholder: "Дата рождения",
      autocomplete: "bday",
      attributes: {
        ...birthdayRange(),
        "aria-label": "Дата рождения",
      },
      validate: validateBirthday,
    },
    bio: {
      type: "textarea",
      placeholder: "Расскажите о себе",
      attributes: { maxlength: MAX_LENGTH.bio },
      validate: validateBio,
    },
    city: {
      type: "text",
      placeholder: "Город",
      autocomplete: "address-level2",
      attributes: { "aria-label": "Город" },
      validate: (value) => [...value.trim()].length > 128 ? "До 128 символов." : "",
    },
    education: {
      type: "text",
      placeholder: "Образование",
      attributes: { "aria-label": "Образование" },
      validate: (value) => [...value.trim()].length > 256 ? "До 256 символов." : "",
    },
    workplace: {
      type: "text",
      placeholder: "Место работы",
      autocomplete: "organization",
      attributes: { "aria-label": "Место работы" },
      validate: (value) => [...value.trim()].length > 256 ? "До 256 символов." : "",
    },
  };
}
